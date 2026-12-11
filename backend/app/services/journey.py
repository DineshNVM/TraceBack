"""
Movement map ("journey") of one object: every place it was observed, in time order.

Observations (reliable sightings of a registered object, or confident detections of a category)
are grouped into *stops*: consecutive observations in the same room at roughly the same spot.
Between stops there is a *move*. Everything returned is derived from real stored photographs;
positions are where the object was *observed*, not a claim about where it is now.
"""
from __future__ import annotations

import math
from datetime import datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import RELIABLE_CONF
from ..models import CapturedImage, Detection, MonitoringSession, RegisteredObject, Room, Sighting, User
from ..vision.taxonomy import BELONGINGS, display_name

SAME_SPOT = 0.09        # normalised centre distance below which two observations are "the same place"
MAX_OBS = 2000


def _iso(dt: datetime | None) -> str | None:
    return dt.isoformat() if dt else None


def _center(d: Detection) -> tuple[float, float]:
    return ((d.x1 + d.x2) / 2, (d.y1 + d.y2) / 2)


def journey(db: Session, user: User, *, object_id: int | None = None, category: str | None = None,
            room_id: int | None = None, session_id: int | None = None, since: datetime | None = None,
            until: datetime | None = None, include_possible: bool = False) -> dict:
    rooms = {r.id: r for r in db.scalars(select(Room).where(Room.user_id == user.id)).all()}
    room_ids = [room_id] if room_id in rooms else list(rooms)
    obj = None
    if object_id is not None:
        obj = db.get(RegisteredObject, object_id)
        if not obj or obj.user_id != user.id:
            raise LookupError("Object not found")
        category = obj.category
    elif not category or category not in BELONGINGS:
        raise ValueError("Unknown category")

    def window(q):
        if session_id is not None:
            q = q.where(CapturedImage.session_id == session_id)
        if since is not None:
            q = q.where(CapturedImage.captured_at >= since)
        if until is not None:
            q = q.where(CapturedImage.captured_at <= until)
        return q

    obs: list[tuple[Detection, CapturedImage, float | None, str]] = []
    if obj is not None:
        verdicts = ["match", "category"] + (["possible"] if include_possible else [])
        q = (select(Sighting, Detection, CapturedImage)
             .join(Detection, Sighting.detection_id == Detection.id)
             .join(CapturedImage, Detection.image_id == CapturedImage.id)
             .where(Sighting.object_id == obj.id, Detection.room_id.in_(room_ids), Sighting.verdict.in_(verdicts)))
        for sg, det, cap in db.execute(window(q).order_by(CapturedImage.captured_at.asc()).limit(MAX_OBS)).all():
            obs.append((det, cap, sg.score, sg.verdict))
    else:
        min_conf = 0.0 if include_possible else RELIABLE_CONF
        q = (select(Detection, CapturedImage).join(CapturedImage, Detection.image_id == CapturedImage.id)
             .where(Detection.room_id.in_(room_ids), Detection.category == category, Detection.confidence >= min_conf))
        best: dict[int, tuple[Detection, CapturedImage]] = {}
        for det, cap in db.execute(window(q).order_by(CapturedImage.captured_at.asc()).limit(MAX_OBS)).all():
            if cap.id not in best or det.confidence > best[cap.id][0].confidence:
                best[cap.id] = (det, cap)
        for det, cap in sorted(best.values(), key=lambda t: t[1].captured_at):
            obs.append((det, cap, None, "category" if det.confidence >= RELIABLE_CONF else "possible"))

    # ---- group into stops ----------------------------------------------------------------
    stops: list[dict] = []
    for det, cap, score, verdict in obs:
        cx, cy = _center(det)
        cur = stops[-1] if stops else None
        if cur and cur["room_id"] == det.room_id and math.dist(cur["_c"], (cx, cy)) < SAME_SPOT:
            n = cur["observations"]
            cur["_c"] = ((cur["_c"][0] * n + cx) / (n + 1), (cur["_c"][1] * n + cy) / (n + 1))
            cur["observations"] = n + 1
            cur["last_seen"] = _iso(cap.captured_at)
            cur["capture_id"] = cap.id
            cur["box"] = [det.x1, det.y1, det.x2, det.y2]
            cur["image"] = {"id": cap.id, "width": cap.width, "height": cap.height, "source": cap.source}
            cur["position"] = det.position_text or cur["position"]
            cur["confidence"] = max(cur["confidence"], det.confidence)
            cur["_captures"].add(cap.id)
            continue
        stops.append({
            "index": len(stops) + 1, "room_id": det.room_id, "room_name": rooms[det.room_id].name,
            "position": det.position_text, "anchor": det.anchor, "_c": (cx, cy),
            "first_seen": _iso(cap.captured_at), "last_seen": _iso(cap.captured_at), "observations": 1,
            "capture_id": cap.id, "box": [det.x1, det.y1, det.x2, det.y2],
            "image": {"id": cap.id, "width": cap.width, "height": cap.height, "source": cap.source},
            "confidence": det.confidence, "verdict": verdict, "score": score, "_captures": {cap.id},
        })
    for s in stops:
        s["center"] = [round(s["_c"][0], 4), round(s["_c"][1], 4)]
        s["captures"] = len(s.pop("_captures"))
        del s["_c"]

    moves = []
    for a, b in zip(stops, stops[1:]):
        moves.append({"from": a["index"], "to": b["index"], "left_after": a["last_seen"], "arrived_by": b["first_seen"],
                      "cross_room": a["room_id"] != b["room_id"],
                      "distance": None if a["room_id"] != b["room_id"] else round(math.dist(a["center"], b["center"]), 3)})

    # ---- per-room canvas (background photo = latest capture in the window) ---------------
    room_out = []
    for rid in dict.fromkeys(s["room_id"] for s in stops):
        bg = db.scalars(window(select(CapturedImage).where(CapturedImage.room_id == rid))
                        .order_by(CapturedImage.captured_at.desc()).limit(1)).first()
        room_out.append({"room_id": rid, "room_name": rooms[rid].name,
                         "background": {"id": bg.id, "width": bg.width, "height": bg.height, "source": bg.source,
                                        "captured_at": _iso(bg.captured_at)} if bg else None,
                         "stops": [s["index"] for s in stops if s["room_id"] == rid]})

    # sessions in which this object was observed (for the "in that recording" filter)
    sess_ids = {cap.session_id for _, cap, _, _ in obs if cap.session_id}
    sessions = []
    if session_id is not None:
        sess_ids.add(session_id)
    if sess_ids:
        for s in db.scalars(select(MonitoringSession).where(MonitoringSession.id.in_(sess_ids))
                            .order_by(MonitoringSession.started_at.desc())).all():
            if s.room_id in rooms:
                sessions.append({"id": s.id, "room_id": s.room_id, "room_name": rooms[s.room_id].name,
                                 "started_at": _iso(s.started_at), "ended_at": _iso(s.ended_at),
                                 "capture_count": s.capture_count, "status": s.status})

    return {
        "object": {"id": obj.id, "name": obj.name, "category": obj.category} if obj else None,
        "category": category, "label": obj.name if obj else display_name(category),
        "filters": {"room_id": room_id, "session_id": session_id, "since": _iso(since), "until": _iso(until),
                    "include_possible": include_possible},
        "stops": stops, "moves": moves, "rooms": room_out, "sessions": sessions,
        "summary": {"observations": len(obs), "stops": len(stops), "moves": len(moves),
                    "room_changes": sum(1 for m in moves if m["cross_room"]),
                    "first_seen": stops[0]["first_seen"] if stops else None,
                    "last_seen": stops[-1]["last_seen"] if stops else None},
    }
