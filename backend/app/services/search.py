"""
"Where are my headphones?" -> the latest reliable photograph of them.

1. Parse the query: strip question words, detect "my", find registered objects and categories.
2. Resolve the target: a registered object (preferred when the words match its name/aliases/
   category) or a generic category.
3. Query history: sightings (registered) or detections (category), newest first, per user.
4. Pick the newest *reliable* one; report honestly whether it is in the room's latest capture.
"""
from __future__ import annotations

import difflib
import re
import time
from datetime import datetime

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..config import RELIABLE_CONF
from ..models import CapturedImage, Detection, RegisteredObject, Room, SearchHistory, Sighting, User
from ..vision.taxonomy import ANCHORS, BELONGINGS, SYNONYMS, display_name, related_categories
from .activity import log_event

STOP = {
    "where", "is", "are", "my", "the", "a", "an", "did", "i", "leave", "left", "put", "find", "me", "was", "were",
    "when", "last", "seen", "detected", "spot", "spotted", "have", "has", "you", "can", "please", "show", "of",
    "to", "in", "at", "it", "its", "lost", "locate", "see", "help", "for", "search", "look", "looking", "our",
    "room", "house", "now", "currently", "location", "missing", "misplaced", "go", "gone", "do", "does", "know",
    "what", "about", "with", "on", "time", "kept", "keep", "placed", "place",
}


def _norm(s: str) -> str:
    return re.sub(r"[^a-z0-9\s-]", " ", s.lower()).strip()


def _tokens(s: str) -> list[str]:
    return [t for t in _norm(s).split() if t and t not in STOP]


def _plural_strip(t: str) -> str:
    return t[:-1] if len(t) > 3 and t.endswith("s") and not t.endswith("ss") else t


def parse_categories(text: str) -> list[str]:
    q = f" {_norm(text)} "
    found: list[tuple[int, str]] = []
    for cat, syns in SYNONYMS.items():
        for s in syns:
            m = re.search(rf"\b{re.escape(s)}\b", q)
            if m:
                found.append((-len(s), cat))   # prefer the longest matching phrase
    found.sort()
    out: list[str] = []
    for _, c in found:
        if c not in out:
            out.append(c)
    if not out:   # fuzzy rescue for typos: "hedphones", "walet"
        vocab = {s: c for c, syns in SYNONYMS.items() for s in syns if " " not in s}
        for t in _tokens(text):
            m = difflib.get_close_matches(t, vocab.keys(), n=1, cutoff=0.8)
            if m and vocab[m[0]] not in out:
                out.append(vocab[m[0]])
    return out


def score_object(obj: RegisteredObject, qtok: list[str], cats: list[str]) -> float:
    name_tok = [_plural_strip(t) for t in _tokens(obj.name)]
    alias_tok = [_plural_strip(t) for a in (obj.aliases or []) for t in _tokens(a)]
    q = [_plural_strip(t) for t in qtok]
    if not q and not cats:
        return 0.0
    s = 0.0
    for t in q:
        if t in name_tok or t in alias_tok:
            s += 1.0
        elif difflib.get_close_matches(t, name_tok + alias_tok, n=1, cutoff=0.82):
            s += 0.7
    if cats:
        if obj.category in cats:
            s += 1.2
        elif obj.category in set().union(*(related_categories(c) for c in cats)):
            s += 0.4
    return s / max(1.0, len(q) * 0.6 + (1 if cats else 0))


def _iso(dt: datetime | None) -> str | None:
    return dt.isoformat() if dt else None


def _latest_capture_per_room(db: Session, room_ids: list[int]) -> dict[int, CapturedImage]:
    if not room_ids:
        return {}
    sub = (select(CapturedImage.room_id, func.max(CapturedImage.captured_at).label("m"))
           .where(CapturedImage.room_id.in_(room_ids)).group_by(CapturedImage.room_id).subquery())
    rows = db.scalars(select(CapturedImage).join(sub, (CapturedImage.room_id == sub.c.room_id)
                                                  & (CapturedImage.captured_at == sub.c.m))).all()
    return {c.room_id: c for c in rows}


def sighting_payload(det: Detection, cap: CapturedImage, room: Room, *, score: float | None, verdict: str,
                     latest: CapturedImage | None) -> dict:
    in_latest = latest is not None and latest.id == cap.id
    return {
        "detection_id": det.id, "capture_id": cap.id, "room_id": room.id, "room_name": room.name,
        "category": det.category, "label": display_name(det.category),
        "detection_confidence": det.confidence, "recognition_score": score, "verdict": verdict,
        "box": [det.x1, det.y1, det.x2, det.y2], "position": det.position_text, "anchor": det.anchor,
        "seen_at": _iso(det.detected_at), "confirmed_until": _iso(cap.confirmed_until),
        "image": {"id": cap.id, "width": cap.width, "height": cap.height, "source": cap.source},
        "in_latest_capture": in_latest,
        "room_latest_capture_at": _iso(latest.captured_at if latest else None),
    }


def search(db: Session, user: User, query: str, room_id: int | None = None, object_id: int | None = None,
           record: bool = True) -> dict:
    t0 = time.perf_counter()
    query = (query or "").strip()[:300]
    rooms = {r.id: r for r in db.scalars(select(Room).where(Room.user_id == user.id)).all()}
    room_ids = [room_id] if room_id in rooms else list(rooms)
    cats = parse_categories(query)
    qtok = _tokens(query)

    objs = db.scalars(select(RegisteredObject).where(RegisteredObject.user_id == user.id)).all()
    target_obj: RegisteredObject | None = None
    alternatives: list[dict] = []
    if object_id:
        target_obj = next((o for o in objs if o.id == object_id), None)
    else:
        scored = sorted(((score_object(o, qtok, cats), o) for o in objs), key=lambda t: -t[0])
        scored = [t for t in scored if t[0] >= 0.55]
        if scored:
            target_obj = scored[0][1]
            alternatives = [{"id": o.id, "name": o.name, "category": o.category}
                            for s, o in scored[1:4] if s >= scored[0][0] * 0.85]
            tied = [o for s, o in scored if abs(s - scored[0][0]) < 1e-6]
            if len(tied) > 1 and cats:
                # "watch" fits "gokul watch" and "bk watch" equally: don't silently pick one; search
                # every watch and let the user choose one of theirs
                target_obj = None
                alternatives = [{"id": o.id, "name": o.name, "category": o.category} for o in tied[:4]]

    category = target_obj.category if target_obj else (cats[0] if cats else None)
    understood = {"query": query, "categories": cats, "keywords": qtok,
                  "target": "object" if target_obj else ("category" if category else None)}

    base = {"understood": understood, "alternatives": alternatives, "rooms_searched": len(room_ids),
            "object": None, "category": category, "label": None, "status": "not_understood", "message": "",
            "result": None, "history": [], "stats": {}}

    if not target_obj and not category:
        base["message"] = ("I couldn't tell which object you mean. Try a name from My Objects or a thing like "
                           "'headphones', 'wallet' or 'keys'.")
        return _finish(db, user, base, t0, record)
    if category in ANCHORS:
        base["message"] = (f"{display_name(category)} is furniture that TraceBack uses as a landmark, "
                           "not a belonging it tracks.")
        return _finish(db, user, base, t0, record)

    latest = _latest_capture_per_room(db, room_ids)

    def category_rows(cat: str) -> list[dict]:
        q = (select(Detection, CapturedImage).join(CapturedImage, Detection.image_id == CapturedImage.id)
             .where(Detection.room_id.in_(room_ids), Detection.category == cat)
             .order_by(Detection.detected_at.desc(), Detection.confidence.desc()).limit(60))
        out, seen_caps = [], set()
        for det, cap in db.execute(q).all():
            if cap.id in seen_caps:   # one entry per photograph (best box first)
                continue
            seen_caps.add(cap.id)
            v = "category" if det.confidence >= RELIABLE_CONF else "possible"
            out.append(sighting_payload(det, cap, rooms[det.room_id], score=None, verdict=v,
                                        latest=latest.get(det.room_id)))
        return out

    total_captures = db.scalar(select(func.count(CapturedImage.id)).where(CapturedImage.room_id.in_(room_ids))) or 0
    rows: list[dict] = []
    if target_obj:
        base["object"] = {"id": target_obj.id, "name": target_obj.name, "category": target_obj.category,
                          "has_references": bool(target_obj.references)}
        base["label"] = target_obj.name
        q = (select(Sighting, Detection, CapturedImage)
             .join(Detection, Sighting.detection_id == Detection.id)
             .join(CapturedImage, Detection.image_id == CapturedImage.id)
             .where(Sighting.object_id == target_obj.id, Detection.room_id.in_(room_ids))
             .order_by(Detection.detected_at.desc()).limit(60))
        for sg, det, cap in db.execute(q).all():
            rows.append(sighting_payload(det, cap, rooms[det.room_id], score=sg.score, verdict=sg.verdict,
                                         latest=latest.get(det.room_id)))
        scanned = db.scalar(select(func.count(Detection.id)).where(
            Detection.room_id.in_(room_ids), Detection.category.in_(related_categories(target_obj.category)))) or 0
        reliable = [r for r in rows if r["verdict"] in ("match", "category")]
    else:
        rows = category_rows(category)
        scanned = len(rows)
        base["label"] = display_name(category)
        reliable = [r for r in rows if r["verdict"] == "category"]

    # A registered object with no confirmed sighting: don't hide a clearly detected thing of the same kind.
    # Show the latest one as "unconfirmed" (it may well be theirs; the camera just couldn't prove it).
    if target_obj and not reliable:
        generic = [r for r in category_rows(target_obj.category) if r["verdict"] == "category"]
        if generic and (not rows or generic[0]["seen_at"] >= rows[0]["seen_at"]):
            g = generic[0]
            base["history"] = rows or generic
            base["fallback"] = "category"
            base["result"] = g
            base["status"] = "uncertain"
            base["stats"] = {"captures_in_scope": total_captures, "candidate_detections": scanned,
                             "sightings": len(base["history"]), "reliable_sightings": 0}
            others = [o.name for o in objs if o.id != target_obj.id and o.category == target_obj.category]
            why = (f" It could also be your {', '.join(others)}." if others else "")
            base["message"] = (f"A {display_name(target_obj.category).lower()} was seen in {g['room_name']}, but TraceBack "
                               f"couldn't confirm it's your {target_obj.name}." + why +
                               " Open the photo to check; adding a clearer reference photo improves recognition.")
            return _finish(db, user, base, t0, record)

    base["history"] = rows
    if not target_obj and len(alternatives) > 1:
        names = ", ".join(a["name"] for a in alternatives[:-1]) + " and " + alternatives[-1]["name"]
        base["ambiguity_note"] = (f"You have {len(alternatives)} registered {_pluralise(display_name(category).lower())} ({names}). "
                                  "This shows the latest one seen; pick one below to see only its sightings.")
    base["stats"] = {"captures_in_scope": total_captures, "candidate_detections": scanned,
                     "sightings": len(rows), "reliable_sightings": len(reliable)}

    if not rows:
        if target_obj and not target_obj.references:
            hint = " This object has no reference photo yet, so TraceBack can only match it by category."
        else:
            hint = ""
        base["status"] = "not_found"
        base["message"] = (f"We couldn't find a reliable recent sighting of {_what(base)}. "
                           f"Try checking another room, or keep monitoring running so new captures can be analysed."
                           + hint)
        return _finish(db, user, base, t0, record)

    if not reliable:
        best = rows[0]
        base["status"] = "uncertain"
        base["result"] = best
        base["message"] = (f"Recognition uncertain: something that may be {_what(base)} was detected in "
                           f"{best['room_name']}, but the match is not strong enough to be sure.")
        return _finish(db, user, base, t0, record)

    best = reliable[0]
    base["result"] = best
    if best["in_latest_capture"]:
        base["status"] = "seen_latest"
        base["message"] = f"{_cap(_what(base))} {'were' if _plural(base) else 'was'} last seen in {best['room_name']}."
    else:
        base["status"] = "not_in_latest"
        base["message"] = (f"{_cap(_what(base))} {'were' if _plural(base) else 'was'} last seen in "
                           f"{best['room_name']}, but {'are' if _plural(base) else 'is'} not detected in that "
                           f"room's most recent capture. {'They' if _plural(base) else 'It'} may have been moved, "
                           f"covered, or simply missed by the camera.")
    # newer uncertain candidates are worth mentioning but never override a reliable sighting
    newer_uncertain = [r for r in rows if r["verdict"] == "possible" and r["seen_at"] > best["seen_at"]]
    if newer_uncertain:
        base["newer_uncertain"] = newer_uncertain[0]
    return _finish(db, user, base, t0, record)


def _pluralise(word: str) -> str:
    if word.endswith("s"):          # headphones, glasses, keys: already plural
        return word
    if word.endswith(("sh", "ch", "x", "z")):
        return word + "es"
    return word + "s"


def _plural(base: dict) -> bool:
    lab = (base.get("label") or "").lower()
    return lab.endswith(("phones", "keys", "glasses", "scissors", "earphones", "headphones", "shoes"))


def _what(base: dict) -> str:
    if base.get("object"):
        n = base["object"]["name"]
        return n if n.lower().startswith(("my ", "the ")) else f"your {n}" if not n[:1].isupper() else n
    return f"your {base['label'].lower()}" if base.get("label") else "that object"


def _cap(s: str) -> str:
    return s[:1].upper() + s[1:]


def _finish(db: Session, user: User, base: dict, t0: float, record: bool) -> dict:
    base["took_ms"] = round((time.perf_counter() - t0) * 1000, 1)
    if record and base["understood"]["query"]:
        res = base.get("result") or {}
        db.add(SearchHistory(user_id=user.id, query=base["understood"]["query"], resolved_label=base.get("label"),
                             status=base["status"], object_id=(base.get("object") or {}).get("id"),
                             detection_id=res.get("detection_id")))
        log_event(db, user.id, "search", f"Searched \"{base['understood']['query']}\" → {base['status'].replace('_', ' ')}",
                  room_id=res.get("room_id"), status=base["status"])
        db.commit()
    return base


def suggestions(db: Session, user: User) -> list[str]:
    objs = db.scalars(select(RegisteredObject).where(RegisteredObject.user_id == user.id)
                      .order_by(RegisteredObject.created_at.desc()).limit(6)).all()
    out = []
    for o in objs[:4]:
        n = o.name.removeprefix('My ').removeprefix('my ')
        last = n.split()[-1].lower() if n.split() else ""
        plural = last.endswith("s") and not last.endswith("ss")
        out.append(f"Where {'are' if plural else 'is'} my {n}?")
    cats = db.execute(select(Detection.category, func.count()).join(Room, Room.id == Detection.room_id)
                      .where(Room.user_id == user.id, Detection.category.in_(BELONGINGS))
                      .group_by(Detection.category).order_by(func.count().desc()).limit(4)).all()
    for c, _ in cats:
        out.append(f"When was the {display_name(c).lower()} last seen?")
    return out[:7] or ["Where are my headphones?", "Find my wallet", "Where did I leave my keys?"]
