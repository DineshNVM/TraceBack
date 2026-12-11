"""Rooms, cameras, monitoring sessions and captures."""
from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from ..config import MAX_UPLOAD_BYTES
from ..db import get_db
from ..models import Camera, CapturedImage, MonitoringSession, Room, User
from ..security import current_user, real_user
from ..services.activity import log_event
from ..storage import storage
from ..vision import pipeline
from ..vision.detector import DetectorUnavailable
from ..vision.imageio import BadImage
from .common import (active_session, camera_out, capture_out, own_capture, own_room, room_out, session_state,
                     settings_of)

router = APIRouter(prefix="/api", tags=["rooms"])
ROOM_KINDS = {"bedroom", "living", "study", "kitchen", "office", "custom"}
INTERVALS = {5, 10, 15, 30, 60, 120, 300}


class RoomIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    kind: str = "custom"
    capture_interval_s: int | None = None


class RoomPatch(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=80)
    kind: str | None = None
    capture_interval_s: int | None = None


class CameraIn(BaseModel):
    label: str = Field(default="Camera", max_length=160)
    device_key: str | None = Field(default=None, max_length=128)
    kind: str = "browser"


class StartIn(BaseModel):
    camera_id: int | None = None
    interval_s: int | None = None


class StopIn(BaseModel):
    reason: str | None = Field(default=None, max_length=80)


def _check_interval(v: int | None) -> None:
    if v is not None and v not in INTERVALS:
        raise HTTPException(422, f"Capture interval must be one of {sorted(INTERVALS)} seconds.")


# ---------------- rooms ----------------
@router.get("/rooms")
def list_rooms(user: User = Depends(current_user), db: Session = Depends(get_db)):
    rooms = db.scalars(select(Room).where(Room.user_id == user.id).order_by(Room.created_at)
                       .options(selectinload(Room.cameras))).all()
    return [room_out(db, r) for r in rooms]


@router.post("/rooms")
def create_room(body: RoomIn, user: User = Depends(real_user), db: Session = Depends(get_db)):
    if body.kind not in ROOM_KINDS:
        raise HTTPException(422, "Unknown room type")
    _check_interval(body.capture_interval_s)
    name = body.name.strip()
    if db.scalar(select(Room).where(Room.user_id == user.id, Room.name == name)):
        raise HTTPException(409, f"You already have a room called {name}.")
    r = Room(user_id=user.id, name=name, kind=body.kind, capture_interval_s=body.capture_interval_s)
    db.add(r)
    db.flush()
    log_event(db, user.id, "room", f"Room {r.name} created", room_id=r.id)
    db.commit()
    return room_out(db, r)


@router.get("/rooms/{room_id}")
def get_room(room_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return room_out(db, own_room(db, user, room_id))


@router.patch("/rooms/{room_id}")
def update_room(room_id: int, body: RoomPatch, user: User = Depends(real_user), db: Session = Depends(get_db)):
    r = own_room(db, user, room_id)
    if body.name is not None:
        new = body.name.strip()
        if not new:
            raise HTTPException(422, "Room name can't be empty.")
        if new.lower() != r.name.lower() and db.scalar(select(Room).where(
                Room.user_id == user.id, Room.id != r.id, func.lower(Room.name) == new.lower())):
            raise HTTPException(409, f"You already have a room called {new}.")
        old = r.name
        r.name = new
        if old != r.name:
            log_event(db, user.id, "room", f"Room {old} renamed to {r.name}", room_id=r.id)
    if body.kind is not None:
        if body.kind not in ROOM_KINDS:
            raise HTTPException(422, "Unknown room type")
        r.kind = body.kind
    if "capture_interval_s" in body.model_fields_set:
        _check_interval(body.capture_interval_s)
        r.capture_interval_s = body.capture_interval_s
    db.commit()
    return room_out(db, r)


@router.delete("/rooms/{room_id}")
def delete_room(room_id: int, user: User = Depends(real_user), db: Session = Depends(get_db)):
    r = own_room(db, user, room_id)
    keys = [k for c in r.captures for k in (c.storage_key, c.thumb_key) if k]
    name = r.name
    db.delete(r)
    log_event(db, user.id, "room", f"Room {name} and its {len(keys) // 2} capture(s) deleted")
    db.commit()
    for k in keys:
        storage.delete(k)
    pipeline.forget_room(room_id)
    return {"ok": True}


# ---------------- cameras ----------------
@router.post("/rooms/{room_id}/cameras")
def add_camera(room_id: int, body: CameraIn, user: User = Depends(real_user), db: Session = Depends(get_db)):
    r = own_room(db, user, room_id)
    if body.kind != "browser":
        raise HTTPException(422, "Only browser cameras are supported in this version. "
                                 "Network (RTSP/IP) cameras are planned via a server-side capture worker.")
    existing = next((c for c in r.cameras if body.device_key and c.device_key == body.device_key), None)
    if existing:
        existing.label = body.label or existing.label
        existing.last_seen_at = datetime.now(timezone.utc)
        db.commit()
        return camera_out(existing)
    c = Camera(room_id=r.id, kind="browser", label=body.label or "Camera", device_key=body.device_key,
               last_seen_at=datetime.now(timezone.utc))
    db.add(c)
    db.flush()
    log_event(db, user.id, "monitoring", f"Camera “{c.label}” connected to {r.name}", room_id=r.id)
    db.commit()
    return camera_out(c)


@router.delete("/cameras/{camera_id}")
def remove_camera(camera_id: int, user: User = Depends(real_user), db: Session = Depends(get_db)):
    c = db.get(Camera, camera_id)
    if not c or c.room.user_id != user.id:
        raise HTTPException(404, "Camera not found")
    log_event(db, user.id, "monitoring", f"Camera “{c.label}” removed from {c.room.name}", room_id=c.room_id)
    db.delete(c)
    db.commit()
    return {"ok": True}


# ---------------- monitoring ----------------
@router.get("/monitoring/active")
def active_sessions(user: User = Depends(current_user), db: Session = Depends(get_db)):
    rows = db.scalars(select(MonitoringSession).join(Room).where(
        Room.user_id == user.id, MonitoringSession.status.in_(("active", "paused")))).all()
    return [session_state(s) for s in rows]


@router.post("/rooms/{room_id}/monitoring/start")
def start_monitoring(room_id: int, body: StartIn, user: User = Depends(real_user), db: Session = Depends(get_db)):
    r = own_room(db, user, room_id)
    st = settings_of(db, user)
    if st.camera_consent_at is None:
        raise HTTPException(412, "Camera consent required. Review and accept the camera notice first.")
    _check_interval(body.interval_s)
    if body.camera_id is not None:
        cam = db.get(Camera, body.camera_id)
        if not cam or cam.room_id != r.id:
            raise HTTPException(404, "Camera not found in this room")
    cur = active_session(db, r.id)
    now = datetime.now(timezone.utc)
    if cur:   # a new start supersedes a stale/paused session (e.g. after a page reload)
        cur.status, cur.ended_at, cur.end_reason = "stopped", now, "superseded"
    interval = body.interval_s or r.capture_interval_s or st.capture_interval_s
    s = MonitoringSession(room_id=r.id, camera_id=body.camera_id, interval_s=interval, status="active", started_at=now)
    db.add(s)
    db.flush()
    log_event(db, user.id, "monitoring", f"Monitoring started in {r.name} (every {interval}s)", room_id=r.id,
              session_id=s.id)
    db.commit()
    pipeline.forget_room(r.id)
    return session_state(s)


def _own_session(db: Session, user: User, sid: int) -> MonitoringSession:
    s = db.get(MonitoringSession, sid)
    if not s or s.room.user_id != user.id:
        raise HTTPException(404, "Monitoring session not found")
    return s


@router.post("/monitoring/{sid}/pause")
def pause(sid: int, user: User = Depends(real_user), db: Session = Depends(get_db)):
    s = _own_session(db, user, sid)
    if s.status == "active":
        s.status = "paused"
        log_event(db, user.id, "monitoring", f"Monitoring paused in {s.room.name}", room_id=s.room_id)
        db.commit()
    return session_state(s)


@router.post("/monitoring/{sid}/resume")
def resume(sid: int, user: User = Depends(real_user), db: Session = Depends(get_db)):
    s = _own_session(db, user, sid)
    if s.status == "paused":
        s.status = "active"
        log_event(db, user.id, "monitoring", f"Monitoring resumed in {s.room.name}", room_id=s.room_id)
        db.commit()
    return session_state(s)


@router.post("/monitoring/{sid}/stop")
def stop(sid: int, body: StopIn | None = None, user: User = Depends(real_user), db: Session = Depends(get_db)):
    s = _own_session(db, user, sid)
    if s.status != "stopped":
        s.status, s.ended_at = "stopped", datetime.now(timezone.utc)
        s.end_reason = (body.reason if body else None) or "user"
        why = {"user": "", "camera_disconnected": " (camera disconnected)", "page_closed": " (page closed)",
               "permission_revoked": " (camera permission revoked)"}.get(s.end_reason, f" ({s.end_reason})")
        log_event(db, user.id, "monitoring",
                  f"Monitoring stopped in {s.room.name}{why}: {s.capture_count} stored, {s.skipped_count} unchanged",
                  room_id=s.room_id)
        db.commit()
    return session_state(s)


# ---------------- captures ----------------
@router.post("/rooms/{room_id}/captures")
async def upload_capture(room_id: int, file: UploadFile = File(...), source: str = Form("camera"),
                         session_id: int | None = Form(None), camera_id: int | None = Form(None),
                         user: User = Depends(real_user), db: Session = Depends(get_db)):
    r = own_room(db, user, room_id)
    if source not in ("camera", "upload"):
        raise HTTPException(422, "source must be camera or upload")
    data = await file.read(MAX_UPLOAD_BYTES + 1)
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(413, "Image too large (max 12 MB).")
    session = None
    if session_id is not None:
        session = db.get(MonitoringSession, session_id)
        if not session or session.room_id != r.id:
            raise HTTPException(404, "Monitoring session not found")
        if session.status != "active":
            raise HTTPException(409, f"Monitoring is {session.status}; capture rejected.")
        if settings_of(db, user).camera_consent_at is None:
            raise HTTPException(412, "Camera consent is not granted; capture rejected.")
    if camera_id is not None:
        cam = db.get(Camera, camera_id)
        if cam and cam.room_id == r.id:
            cam.last_seen_at = datetime.now(timezone.utc)
    try:
        # heavy CV work off the event loop; detector serialises model access internally
        return await run_in_threadpool(pipeline.process_capture, db, user, r, data, source=source,
                                       session=session, camera_id=camera_id, force=(source == "upload"))
    except BadImage as e:
        log_event(db, user.id, "capture", f"{r.name}: capture rejected — {e}", room_id=r.id)
        db.commit()
        raise HTTPException(422, str(e))
    except DetectorUnavailable as e:
        raise HTTPException(503, f"Object detector is not available: {e}")


@router.get("/rooms/{room_id}/captures")
def list_captures(room_id: int, limit: int = Query(24, le=200), before: str | None = None,
                  user: User = Depends(current_user), db: Session = Depends(get_db)):
    r = own_room(db, user, room_id)
    q = select(CapturedImage).where(CapturedImage.room_id == r.id).options(selectinload(CapturedImage.detections))
    if before:
        q = q.where(CapturedImage.captured_at < datetime.fromisoformat(before))
    caps = db.scalars(q.order_by(CapturedImage.captured_at.desc()).limit(limit)).all()
    return [capture_out(c, with_detections=True) for c in caps]


@router.get("/captures/{cap_id}")
def get_capture(cap_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    c = own_capture(db, user, cap_id)
    out = capture_out(c, with_detections=True)
    out["room_name"] = c.room.name
    return out


@router.post("/captures/{cap_id}/reanalyse")
async def reanalyse_capture(cap_id: int, user: User = Depends(real_user), db: Session = Depends(get_db)):
    """Re-run the current detector on a stored photo (e.g. after a model upgrade)."""
    c = own_capture(db, user, cap_id)
    try:
        await run_in_threadpool(pipeline.reanalyse_capture, db, user, c)
    except DetectorUnavailable as e:
        raise HTTPException(503, str(e))
    out = capture_out(c, with_detections=True)
    out["room_name"] = c.room.name
    return out


@router.post("/captures/reanalyse")
async def reanalyse_outdated(user: User = Depends(real_user), db: Session = Depends(get_db)):
    """Re-run the current detector on every photo that an older model version analysed."""
    from ..vision.detector import detector
    caps = db.scalars(select(CapturedImage).join(Room).where(
        Room.user_id == user.id, CapturedImage.source != "demo",
        (CapturedImage.model_name != detector.name) | CapturedImage.model_name.is_(None))).all()
    done = 0
    for c in caps:
        try:
            await run_in_threadpool(pipeline.reanalyse_capture, db, user, c)
            done += 1
        except DetectorUnavailable as e:
            raise HTTPException(503, str(e))
        except Exception:   # a missing/corrupt file shouldn't stop the rest
            db.rollback()
    if done:
        log_event(db, user.id, "capture", f"{done} photo(s) re-analysed with the latest detector")
        db.commit()
    return {"reanalysed": done, "outdated": len(caps), "model": detector.name}


@router.delete("/captures/{cap_id}")
def delete_capture(cap_id: int, user: User = Depends(real_user), db: Session = Depends(get_db)):
    c = own_capture(db, user, cap_id)
    keys = [k for k in (c.storage_key, c.thumb_key) if k]
    room_id, room_name = c.room_id, c.room.name
    db.delete(c)
    log_event(db, user.id, "privacy", f"A capture from {room_name} was deleted", room_id=room_id)
    db.commit()
    for k in keys:
        storage.delete(k)
    pipeline.forget_room(room_id)
    return {"ok": True}


@router.delete("/captures")
def delete_all_history(user: User = Depends(real_user), db: Session = Depends(get_db)):
    caps = db.scalars(select(CapturedImage).join(Room).where(Room.user_id == user.id)).all()
    keys = [k for c in caps for k in (c.storage_key, c.thumb_key) if k]
    for c in caps:
        pipeline.forget_room(c.room_id)
        db.delete(c)
    db.execute(MonitoringSession.__table__.delete().where(
        MonitoringSession.room_id.in_(select(Room.id).where(Room.user_id == user.id)),
        MonitoringSession.status == "stopped"))
    log_event(db, user.id, "privacy", f"All monitoring history deleted ({len(caps)} captures)")
    db.commit()
    for k in keys:
        storage.delete(k)
    return {"ok": True, "deleted": len(caps)}
