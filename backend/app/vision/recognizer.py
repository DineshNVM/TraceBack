"""
Personal-belonging recognition: decide which generic detections are *the user's* object.

A generic "headphones" detection is never assumed to be "My Black Headphones". It becomes a
sighting only when its crop is visually similar to the object's reference photos:
  score >= MATCH_STRONG   -> verdict "match"
  score >= MATCH_POSSIBLE -> verdict "possible" (shown as uncertain)
  otherwise               -> not attributed
Objects registered without usable reference photos fall back to verdict "category"
(clearly labelled in the UI as "matched by category only").
"""
from __future__ import annotations

from dataclasses import dataclass, field

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from ..config import MATCH_POSSIBLE, MATCH_STRONG, RELIABLE_CONF
from ..models import Detection, RegisteredObject, Sighting
from . import features as F
from .taxonomy import related_categories


@dataclass
class ObjectProfile:
    obj: RegisteredObject
    refs: list[dict] = field(default_factory=list)

    @property
    def has_refs(self) -> bool:
        return any(r for r in self.refs)


def load_profiles(db: Session, user_id: int) -> list[ObjectProfile]:
    objs = db.scalars(select(RegisteredObject).where(RegisteredObject.user_id == user_id)
                      .options(selectinload(RegisteredObject.references))).all()
    out = []
    for o in objs:
        refs = [F.unpack(r.features) for r in o.references if r.features]
        out.append(ObjectProfile(o, [r for r in refs if r]))
    return out


def score_detection(profile: ObjectProfile, det_feats: dict) -> tuple[float, dict]:
    best, best_parts = 0.0, {}
    for ref in profile.refs:
        s, parts = F.similarity(det_feats, ref)
        if s > best:
            best, best_parts = s, parts
    return best, best_parts


def match_frame(db: Session, profiles: list[ObjectProfile], dets: list[tuple[Detection, dict]]) -> list[Sighting]:
    """Attribute detections of a single frame to registered objects. Returns new Sighting rows (added to db)."""
    proposals: list[tuple[float, ObjectProfile, Detection, str, str]] = []
    for p in profiles:
        cats = related_categories(p.obj.category)
        cands = [(d, f) for d, f in dets if d.category in cats]
        if not cands:
            continue
        if p.has_refs:
            scored = []
            for d, f in cands:
                if not f:
                    continue
                s, parts = score_detection(p, f)
                if d.category != p.obj.category:
                    s *= 0.92   # confusable class: require a bit more visual evidence
                scored.append((s, d, parts))
            if not scored:
                continue
            s, d, parts = max(scored, key=lambda t: t[0])
            if s >= MATCH_POSSIBLE:
                verdict = "match" if s >= MATCH_STRONG and d.confidence >= 0.2 else "possible"
                method = "+".join(parts.keys()) or "visual"
                proposals.append((s, p, d, verdict, method))
        else:
            exact = [(d, f) for d, f in cands if d.category == p.obj.category]
            if exact:
                d = max(exact, key=lambda t: t[0].confidence)[0]
                verdict = "category" if d.confidence >= RELIABLE_CONF else "possible"
                proposals.append((d.confidence, p, d, verdict, "category-only"))

    # one detection can only be confidently *one* registered object
    proposals.sort(key=lambda t: -t[0])
    claimed: set[int] = set()
    out: list[Sighting] = []
    for s, p, d, verdict, method in proposals:
        if verdict == "match" and d.id in claimed:
            verdict = "possible"
        if verdict == "match":
            claimed.add(d.id)
        sg = Sighting(obj=p.obj, detection=d, score=round(float(s), 4), verdict=verdict,
                      method=method, seen_at=d.detected_at)
        db.add(sg)
        out.append(sg)
    return out


def backfill(db: Session, obj: RegisteredObject, room_ids: list[int], limit: int = 3000) -> int:
    """After registering (or updating) an object, re-scan stored detection features in history
    so earlier sightings appear immediately. Uses stored features; no image re-processing."""
    db.query(Sighting).filter(Sighting.object_id == obj.id).delete()
    if not room_ids:
        return 0
    profile = next((p for p in load_profiles(db, obj.user_id) if p.obj.id == obj.id), None)
    if profile is None:
        return 0
    cats = related_categories(obj.category)
    dets = db.scalars(select(Detection).where(Detection.room_id.in_(room_ids), Detection.category.in_(cats))
                      .order_by(Detection.detected_at.desc()).limit(limit)).all()
    by_image: dict[int, list[tuple[Detection, dict]]] = {}
    for d in dets:
        by_image.setdefault(d.image_id, []).append((d, F.unpack(d.embedding)))
    n = 0
    for frame in by_image.values():
        n += len(match_frame(db, [profile], frame))
    return n
