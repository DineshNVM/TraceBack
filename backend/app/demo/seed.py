"""
DEMO MODE data: a separate demo account with illustrated sample rooms and SAMPLE annotations.

Isolation rules:
  * lives only under the dedicated demo user (is_demo=True); real accounts never see it;
  * every capture has source="demo" and the image itself is stamped "DEMO ILLUSTRATION";
  * detections are sample annotations (model_name="demo-annotation"), not model output;
  * the demo account is read-only (no camera, no uploads).
Search, last-seen, timelines etc. run through the *real* code paths over this data.
The dataset is re-generated relative to "now" when it is older than 12 hours.
"""
from __future__ import annotations

import random
from datetime import datetime, timedelta, timezone
from pathlib import Path

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..config import IMAGES_DIR
from ..models import (ActivityEvent, CapturedImage, Detection, MonitoringSession, ReferenceImage, RegisteredObject,
                      Room, Sighting, User, UserSettings)
from ..security import hash_password
from ..vision import spatial
from ..vision.detector import Box
from . import scenes as S

DEMO_EMAIL = "demo@roomrecall.local"
SEED_VERSION = 6


# ------------------------------------------------------------------ scene builders
def bedroom(p: dict) -> S.Scene:
    sc = S.Scene()
    sc.parts.append(S.shell())
    sc.parts.append(S.window(1010, 130, 260, 170))
    sc.parts.append(S.shelf(40, 250, 150))
    sc.parts.append(S.rug(1000, 840, 420, 60))
    d, box = S.desk(250, 720, 470)
    sc.add("table", 0.86, box=box, svg=d)
    m, mb = S.monitor(430, 478)
    sc.add("monitor", 0.91, box=mb, svg=m)
    l, lb = S.lamp(680, 478)
    sc.add("lamp", 0.77, box=lb, svg=l)
    b, bb = S.bed()
    sc.add("bed", 0.93, box=bb, svg=b)
    for key, fn in (("headphones", S.headphones), ("keys", S.keys), ("bottle", S.bottle), ("wallet", S.wallet),
                    ("phone", S.phone), ("glasses", S.glasses), ("book", S.book)):
        if key in p:
            x, y, s, conf, *kw = p[key]
            sc.add(key, conf, fn(x, y, s, **(kw[0] if kw else {})))
    c, cb = S.chair(330, 720)
    sc.add("chair", 0.81, box=cb, svg=c)
    pl, pb = S.plant(1490, 880, 1.15)
    sc.add("plant", 0.74, box=pb, svg=pl)
    if "backpack" in p:
        x, y, s, conf = p["backpack"]
        sc.add("backpack", conf, S.backpack(x, y, s))
    return sc


def living(p: dict) -> S.Scene:
    sc = S.Scene()
    sc.parts.append(S.shell(wall="url(#wall)"))
    sc.parts.append(S.window(330, 120, 220, 170))
    sc.parts.append(S.window(1060, 120, 220, 170))
    sc.parts.append(S.rug(800, 830, 520, 70, "#2f3a4f"))
    so, sb = S.sofa(400, 1200, 560)
    sc.add("sofa", 0.92, box=sb, svg=so)
    for key, fn in (("remote", S.remote), ("phone", S.phone), ("book", S.book)):
        if key in p and p[key][1] < 700:
            x, y, s, conf, *kw = p[key]
            sc.add(key, conf, fn(x, y, s, **(kw[0] if kw else {})))
    ct, cb = S.coffee_table(800, 760, 460)
    sc.add("table", 0.88, box=cb, svg=ct)
    for key, fn in (("wallet", S.wallet), ("keys", S.keys), ("cup", S.mug), ("remote", S.remote),
                    ("phone", S.phone), ("book", S.book), ("headphones", S.headphones)):
        if key in p and p[key][1] >= 700:
            x, y, s, conf, *kw = p[key]
            sc.add(key, conf, fn(x, y, s, **(kw[0] if kw else {})))
    pl, pb = S.plant(1430, 700, 1.3)
    sc.add("plant", 0.8, box=pb, svg=pl)
    l, lb = S.lamp(250, 600)
    sc.add("lamp", 0.7, box=lb, svg=l)
    return sc


def study(p: dict) -> S.Scene:
    sc = S.Scene()
    sc.parts.append(S.shell(wall="url(#wall)"))
    sc.parts.append(S.window(1120, 120, 200, 160))
    sc.parts.append(S.shelf(40, 230, 150))
    sc.parts.append(S.shelf(40, 360, 150))
    d, box = S.desk(330, 1080, 480, 64)
    sc.add("table", 0.89, box=box, svg=d)
    m1, mb1 = S.monitor(560, 490, 260, 150)
    m2, mb2 = S.monitor(850, 490, 260, 150)
    sc.add("monitor", 0.92, box=mb1, svg=m1)
    sc.add("monitor", 0.9, box=mb2, svg=m2)
    l, lb = S.lamp(1030, 490)
    sc.add("lamp", 0.74, box=lb, svg=l)
    for key, fn in (("laptop", S.laptop), ("cup", S.mug), ("keys", S.keys), ("glasses", S.glasses),
                    ("book", S.book), ("phone", S.phone), ("headphones", S.headphones)):
        if key in p:
            x, y, s, conf, *kw = p[key]
            sc.add(key, conf, fn(x, y, s, **(kw[0] if kw else {})))
    c, cb = S.chair(700, 760)
    sc.add("chair", 0.84, box=cb, svg=c)
    pl, pb = S.plant(1450, 820, 1.2)
    sc.add("plant", 0.77, box=pb, svg=pl)
    return sc


# minutes-before-now, placements {category: (x, y, scale, confidence, kwargs?)}
BEDROOM = [
    (372, {"headphones": (605, 515, 0.85, 0.83), "bottle": (695, 516, 0.8, 0.88), "keys": (520, 518, 0.8, 0.71),
           "phone": (1120, 690, 1.0, 0.86)}),
    (318, {"headphones": (605, 515, 0.85, 0.85), "bottle": (695, 516, 0.8, 0.87), "keys": (520, 518, 0.8, 0.69),
           "wallet": (1235, 650, 1.0, 0.8)}),
    (276, {"headphones": (975, 640, 1.0, 0.88, {"rot": -10}), "bottle": (695, 516, 0.8, 0.89),
           "keys": (520, 518, 0.8, 0.7), "wallet": (1235, 650, 1.0, 0.82)}),
    (205, {"bottle": (695, 516, 0.8, 0.88), "backpack": (170, 880, 1.1, 0.84)}),
    (152, {"headphones": (1010, 708, 1.05, 0.9, {"rot": 8}), "bottle": (695, 516, 0.8, 0.86),
           "backpack": (170, 880, 1.1, 0.83)}),
    (38, {"headphones": (1010, 708, 1.05, 0.91, {"rot": 8}), "bottle": (1320, 640, 0.95, 0.84),
          "glasses": (560, 517, 0.8, 0.46), "backpack": (170, 880, 1.1, 0.85)}),
]
LIVING = [
    (300, {"remote": (560, 610, 1.0, 0.78), "keys": (900, 790, 1.0, 0.74), "book": (700, 795, 1.0, 0.7)}),
    (241, {"remote": (560, 610, 1.0, 0.8), "wallet": (760, 800, 1.1, 0.84), "book": (700, 795, 1.0, 0.71)}),
    (178, {"remote": (560, 610, 1.0, 0.79), "wallet": (760, 800, 1.1, 0.86), "cup": (930, 800, 1.1, 0.83)}),
    (96, {"remote": (980, 610, 1.0, 0.81, {"rot": -30}), "phone": (650, 612, 1.0, 0.85), "cup": (930, 800, 1.1, 0.82)}),
    (24, {"remote": (980, 610, 1.0, 0.8, {"rot": -30}), "cup": (930, 800, 1.1, 0.84),
          "headphones": (700, 810, 1.0, 0.41)}),
]
STUDY = [
    (420, {"laptop": (700, 540, 0.8, 0.92), "cup": (960, 538, 0.85, 0.86), "book": (420, 540, 0.9, 0.73)}),
    (262, {"laptop": (700, 540, 0.8, 0.93), "cup": (960, 538, 0.85, 0.85), "keys": (420, 538, 0.85, 0.76),
           "book": (1010, 545, 0.9, 0.7)}),
    (61, {"laptop": (700, 540, 0.8, 0.92), "keys": (430, 538, 0.85, 0.78), "glasses": (920, 538, 0.85, 0.48),
          "phone": (1000, 545, 0.9, 0.84)}),
]

OBJECTS = [
    # name, category, description, aliases, (draw fn, kwargs), {(room, capture_idx): score}
    ("My Black Headphones", "headphones", "Black over-ear wireless headphones with a grey inner band.",
     ["headset", "cans"], (S.headphones, {}),
     {("Bedroom", 0): 0.81, ("Bedroom", 1): 0.83, ("Bedroom", 2): 0.86, ("Bedroom", 4): 0.88, ("Bedroom", 5): 0.89,
      ("Living Room", 4): 0.52}),
    ("My Blue Wallet", "wallet", "Navy-blue leather bifold wallet with white stitching.", ["purse"], (S.wallet, {}),
     {("Bedroom", 1): 0.79, ("Bedroom", 2): 0.8, ("Living Room", 1): 0.84, ("Living Room", 2): 0.85}),
    ("House Keys", "keys", "Two keys (silver + brass) on a ring with a red fob.", ["keychain"], (S.keys, {}),
     {("Bedroom", 0): 0.74, ("Bedroom", 1): 0.72, ("Bedroom", 2): 0.73, ("Living Room", 0): 0.77,
      ("Study Room", 1): 0.79, ("Study Room", 2): 0.81}),
    ("Water Bottle", "bottle", "Teal insulated steel bottle with a black cap.", ["flask"], (S.bottle, {}),
     {("Bedroom", i): 0.82 - i * 0.01 for i in range(6)}),
    ("Reading Glasses", "glasses", "Thin black frames.", ["specs"], (S.glasses, {}),
     {("Bedroom", 5): 0.55, ("Study Room", 2): 0.57}),
    ("Laptop Charger", "charger", "White 65W USB-C power brick with cable.", ["adapter"], (S.charger, {}), {}),
]


def _write_svg(name: str, svg: str) -> str:
    key = f"demo/{name}.svg"
    p = IMAGES_DIR / key
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(svg, encoding="utf-8")
    return key


def _needs_seed(db: Session, u: User | None) -> bool:
    if u is None:
        return True
    latest = db.scalar(select(func.max(CapturedImage.captured_at)).join(Room).where(Room.user_id == u.id))
    if latest is None:
        return True
    if latest.tzinfo is None:
        latest = latest.replace(tzinfo=timezone.utc)
    marker = db.scalar(select(ActivityEvent).where(ActivityEvent.user_id == u.id, ActivityEvent.kind == "demo_seed"))
    if not marker or (marker.data or {}).get("v") != SEED_VERSION:
        return True
    return datetime.now(timezone.utc) - latest > timedelta(hours=12)


def ensure_demo(db: Session) -> User:
    u = db.scalar(select(User).where(User.email == DEMO_EMAIL))
    if not _needs_seed(db, u):
        return u
    if u is not None:
        db.delete(u)
        db.commit()
    u = User(email=DEMO_EMAIL, name="Demo Explorer", password_hash=hash_password(random.randbytes(16).hex()),
             is_demo=True)
    u.settings = UserSettings(capture_interval_s=15, retention_days=0,
                              camera_consent_at=None)
    db.add(u)
    db.flush()
    _seed(db, u)
    db.commit()
    return u


def _seed(db: Session, u: User) -> None:
    now = datetime.now(timezone.utc).replace(microsecond=0)
    rnd = random.Random(7)
    rooms_spec = [("Bedroom", "bedroom", bedroom, BEDROOM), ("Living Room", "living", living, LIVING),
                  ("Study Room", "study", study, STUDY)]
    det_index: dict[tuple[str, int], dict[str, Detection]] = {}

    for rname, kind, builder, caps in rooms_spec:
        room = Room(user_id=u.id, name=rname, kind=kind, capture_interval_s=15)
        db.add(room)
        db.flush()
        first = now - timedelta(minutes=caps[0][0] + 3)
        last = now - timedelta(minutes=caps[-1][0] - 2)
        sess = MonitoringSession(room_id=room.id, status="stopped", interval_s=15, started_at=first, ended_at=last,
                                 last_capture_at=last, capture_count=len(caps),
                                 skipped_count=rnd.randint(140, 420), end_reason="demo")
        db.add(sess)
        db.flush()
        db.add(ActivityEvent(user_id=u.id, room_id=room.id, kind="monitoring", created_at=first,
                             message=f"[DEMO] Monitoring started in {rname} (every 15s)"))
        db.add(ActivityEvent(user_id=u.id, room_id=room.id, kind="monitoring", created_at=last,
                             message=f"[DEMO] Monitoring stopped in {rname}: {len(caps)} stored, "
                                     f"{sess.skipped_count} unchanged"))
        for i, (mins, placement) in enumerate(caps):
            t = now - timedelta(minutes=mins)
            sc = builder(placement)
            key = _write_svg(f"{kind}_{i}", sc.render(f"{rname.upper()} · SAMPLE {i + 1}"))
            cap = CapturedImage(room_id=room.id, session_id=sess.id, source="demo", storage_key=key, thumb_key=key,
                                width=S.W, height=S.H, captured_at=t, confirmed_until=None,
                                model_name="demo-annotation", inference_ms=None)
            db.add(cap)
            db.flush()
            boxes = [Box(c, conf, *b) for c, conf, b in sc.norm_boxes()]
            dets: dict[str, Detection] = {}
            for b in boxes:
                text, anchor = spatial.describe(b, boxes) if b.category not in spatial.SUPPORTS and \
                    b.category not in ("monitor", "lamp", "plant") else (None, None)
                d = Detection(image_id=cap.id, room_id=room.id, category=b.category, confidence=b.confidence,
                              x1=b.x1, y1=b.y1, x2=b.x2, y2=b.y2, position_text=text, anchor=anchor, detected_at=t)
                db.add(d)
                dets[b.category] = d
            db.flush()
            det_index[(rname, i)] = dets
            bel = [b.category for b in boxes if b.category not in spatial.SUPPORTS + ("monitor", "lamp", "plant")]
            db.add(ActivityEvent(user_id=u.id, room_id=room.id, kind="capture", created_at=t,
                                 message=f"[DEMO] {rname}: {len(bel)} belonging(s) annotated ({', '.join(bel) or 'none'})",
                                 data={"capture_id": cap.id, "source": "demo"}))

    for name, cat, desc, aliases, (fn, kw), hits in OBJECTS:
        o = RegisteredObject(user_id=u.id, name=name, category=cat, description=desc, aliases=aliases,
                             created_at=now - timedelta(hours=8))
        db.add(o)
        db.flush()
        rkey = _write_svg(f"ref_{cat}", S.reference_card(fn, name.upper(), **kw))
        db.add(ReferenceImage(object_id=o.id, storage_key=rkey, crop_source="full", quality="ok", features=None))
        db.add(ActivityEvent(user_id=u.id, kind="object", created_at=now - timedelta(hours=8),
                             message=f"[DEMO] Registered {name} (1 reference photo)", data={"object_id": o.id}))
        for (rname, idx), score in hits.items():
            d = det_index.get((rname, idx), {}).get(cat)
            if d is None:
                continue
            verdict = "match" if score >= 0.66 else "possible"
            db.add(Sighting(object_id=o.id, detection_id=d.id, score=score, verdict=verdict,
                            method="demo-annotation", seen_at=d.detected_at))
            if verdict == "match":
                db.add(ActivityEvent(user_id=u.id, kind="detection", created_at=d.detected_at,
                                     room_id=d.room_id, message=f"[DEMO] {name} seen in {rname}",
                                     data={"object_id": o.id, "score": score}))
    db.add(ActivityEvent(user_id=u.id, kind="demo_seed", message="Demo dataset generated", data={"v": SEED_VERSION},
                         created_at=now - timedelta(hours=9)))


def write_landing_assets(out: Path) -> None:
    """Static illustrations for the marketing page hero (no backend needed)."""
    import json
    out.mkdir(parents=True, exist_ok=True)
    meta = {}
    for name, (mins, p) in {"desk": BEDROOM[0], "bed": BEDROOM[5]}.items():
        sc = bedroom(p)
        (out / f"hero-{name}.svg").write_text(sc.render("BEDROOM · ILLUSTRATION"), encoding="utf-8")
        boxes = [Box(c, conf, *b) for c, conf, b in sc.norm_boxes()]
        meta[name] = [{"category": b.category, "confidence": b.confidence, "box": [b.x1, b.y1, b.x2, b.y2],
                       "position": spatial.describe(b, boxes)[0]} for b in boxes]
    (out / "hero.json").write_text(json.dumps(meta, indent=1))
