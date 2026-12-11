"""Shared helpers for routers: ownership checks and serializers."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..models import Camera, CapturedImage, Detection, MonitoringSession, RegisteredObject, Room, User, UserSettings
from ..vision.taxonomy import BELONGINGS, display_name


def iso(dt: datetime | None) -> str | None:
    return dt.isoformat() if dt else None


def settings_of(db: Session, user: User) -> UserSettings:
    if user.settings is None:
        user.settings = UserSettings()
        db.add(user.settings)
        db.commit()
    return user.settings


def own_room(db: Session, user: User, room_id: int) -> Room:
    r = db.get(Room, room_id)
    if not r or r.user_id != user.id:
        raise HTTPException(404, "Room not found")
    return r


def own_capture(db: Session, user: User, cap_id: int) -> CapturedImage:
    c = db.get(CapturedImage, cap_id)
    if not c or c.room.user_id != user.id:
        raise HTTPException(404, "Capture not found")
    return c


def own_object(db: Session, user: User, obj_id: int) -> RegisteredObject:
    o = db.get(RegisteredObject, obj_id)
    if not o or o.user_id != user.id:
        raise HTTPException(404, "Object not found")
    return o


def session_state(s: MonitoringSession | None) -> dict | None:
    if not s:
        return None
    now = datetime.now(timezone.utc)
    stale = False
    if s.status == "active":
        ref = s.last_capture_at or s.started_at
        stale = (now - ref) > timedelta(seconds=max(45, s.interval_s * 3))
    return {"id": s.id, "room_id": s.room_id, "camera_id": s.camera_id, "status": s.status, "interval_s": s.interval_s,
            "started_at": iso(s.started_at), "ended_at": iso(s.ended_at), "last_capture_at": iso(s.last_capture_at),
            "capture_count": s.capture_count, "skipped_count": s.skipped_count, "stale": stale,
            "end_reason": s.end_reason}


def active_session(db: Session, room_id: int) -> MonitoringSession | None:
    return db.scalar(select(MonitoringSession).where(MonitoringSession.room_id == room_id,
                                                     MonitoringSession.status.in_(("active", "paused")))
                     .order_by(MonitoringSession.started_at.desc()))


def camera_out(c: Camera) -> dict:
    return {"id": c.id, "room_id": c.room_id, "kind": c.kind, "label": c.label, "device_key": c.device_key,
            "last_seen_at": iso(c.last_seen_at)}


def capture_out(c: CapturedImage, with_detections: bool = False) -> dict:
    d = {"id": c.id, "room_id": c.room_id, "source": c.source, "width": c.width, "height": c.height,
         "captured_at": iso(c.captured_at), "confirmed_until": iso(c.confirmed_until), "model": c.model_name,
         "inference_ms": c.inference_ms, "session_id": c.session_id,
         "detection_count": len(c.detections)}
    if with_detections:
        d["detections"] = [detection_out(x) for x in sorted(c.detections, key=lambda x: -x.confidence)]
    return d


def detection_out(x: Detection) -> dict:
    return {"id": x.id, "category": x.category, "label": display_name(x.category), "confidence": x.confidence,
            "box": [x.x1, x.y1, x.x2, x.y2], "position": x.position_text, "anchor": x.anchor,
            "is_belonging": x.category in BELONGINGS,
            "sightings": [{"object_id": s.object_id, "object_name": s.obj.name, "verdict": s.verdict,
                           "score": s.score} for s in x.sightings]}


def room_out(db: Session, r: Room) -> dict:
    latest = db.scalar(select(CapturedImage).where(CapturedImage.room_id == r.id)
                       .order_by(CapturedImage.captured_at.desc()).limit(1))
    n_caps = db.scalar(select(func.count(CapturedImage.id)).where(CapturedImage.room_id == r.id)) or 0
    latest_dets = []
    if latest:
        latest_dets = [detection_out(x) for x in sorted(latest.detections, key=lambda x: -x.confidence)]
    return {"id": r.id, "name": r.name, "kind": r.kind, "capture_interval_s": r.capture_interval_s,
            "created_at": iso(r.created_at), "cameras": [camera_out(c) for c in r.cameras],
            "capture_count": n_caps, "latest_capture": capture_out(latest) if latest else None,
            "latest_detections": latest_dets, "session": session_state(active_session(db, r.id))}
