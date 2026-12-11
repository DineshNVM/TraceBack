"""Search, activity, settings, images, metadata and dashboard summary."""
from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import (ActivityEvent, CapturedImage, Detection, MonitoringSession, ReferenceImage, RegisteredObject, Room,
                      SearchHistory, Sighting, User)
from ..security import current_user, real_user, user_from_query_token
from ..services import journey as journey_svc
from ..services import search as search_svc
from ..services.activity import log_event
from ..storage import storage
from ..vision.detector import detector
from ..vision.features import embedder
from ..vision.taxonomy import BELONGINGS, display_name
from .common import iso, own_capture, settings_of

router = APIRouter(prefix="/api", tags=["misc"])


# ---------------- search ----------------
class SearchIn(BaseModel):
    query: str = Field(min_length=1, max_length=300)
    room_id: int | None = None
    object_id: int | None = None


@router.post("/search")
def do_search(body: SearchIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return search_svc.search(db, user, body.query, room_id=body.room_id, object_id=body.object_id)


@router.get("/journey")
def journey(object_id: int | None = None, category: str | None = None, room_id: int | None = None,
            session_id: int | None = None, since: datetime | None = None, until: datetime | None = None,
            include_possible: bool = False, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Movement map of one object: where it was observed, in order, grouped into stops."""
    if object_id is None and not category:
        raise HTTPException(422, "Give object_id or category")
    if category:
        category = search_svc.parse_categories(category)[:1][0] if search_svc.parse_categories(category) else category
    try:
        return journey_svc.journey(db, user, object_id=object_id, category=category, room_id=room_id,
                                   session_id=session_id, since=since, until=until, include_possible=include_possible)
    except LookupError as e:
        raise HTTPException(404, str(e))
    except ValueError as e:
        raise HTTPException(422, str(e))


@router.get("/search/suggestions")
def suggest(user: User = Depends(current_user), db: Session = Depends(get_db)):
    return search_svc.suggestions(db, user)


@router.get("/search/history")
def search_history(limit: int = Query(20, le=200), user: User = Depends(current_user), db: Session = Depends(get_db)):
    rows = db.scalars(select(SearchHistory).where(SearchHistory.user_id == user.id)
                      .order_by(SearchHistory.created_at.desc()).limit(limit)).all()
    return [{"id": r.id, "query": r.query, "label": r.resolved_label, "status": r.status, "object_id": r.object_id,
             "created_at": iso(r.created_at)} for r in rows]


@router.delete("/search/history")
def clear_search_history(user: User = Depends(current_user), db: Session = Depends(get_db)):
    db.query(SearchHistory).filter(SearchHistory.user_id == user.id).delete()
    db.commit()
    return {"ok": True}


# ---------------- activity ----------------
@router.get("/activity")
def activity(kind: str | None = None, room_id: int | None = None, limit: int = Query(80, le=500),
             before: str | None = None, order: str = "desc", user: User = Depends(current_user),
             db: Session = Depends(get_db)):
    q = select(ActivityEvent).where(ActivityEvent.user_id == user.id)
    if kind:
        q = q.where(ActivityEvent.kind.in_(kind.split(",")))
    if room_id:
        q = q.where(ActivityEvent.room_id == room_id)
    if before:
        q = q.where(ActivityEvent.created_at < datetime.fromisoformat(before))
    q = q.order_by(ActivityEvent.created_at.asc() if order == "asc" else ActivityEvent.created_at.desc()).limit(limit)
    rooms = {r.id: r.name for r in db.scalars(select(Room).where(Room.user_id == user.id))}
    return [{"id": e.id, "kind": e.kind, "message": e.message, "room_id": e.room_id,
             "room_name": rooms.get(e.room_id), "data": e.data, "created_at": iso(e.created_at)}
            for e in db.scalars(q)]


# ---------------- settings ----------------
class SettingsIn(BaseModel):
    capture_interval_s: int | None = None
    retention_days: int | None = Field(default=None, ge=0, le=365)
    store_full_resolution: bool | None = None
    jpeg_quality: int | None = Field(default=None, ge=50, le=95)
    skip_unchanged_frames: bool | None = None
    keep_frames_without_detections: bool | None = None
    min_confidence: float | None = Field(default=None, ge=0.1, le=0.8)


def settings_out(st) -> dict:
    return {"capture_interval_s": st.capture_interval_s, "retention_days": st.retention_days,
            "store_full_resolution": st.store_full_resolution, "jpeg_quality": st.jpeg_quality,
            "skip_unchanged_frames": st.skip_unchanged_frames,
            "keep_frames_without_detections": st.keep_frames_without_detections,
            "min_confidence": st.min_confidence, "camera_consent_at": iso(st.camera_consent_at)}


@router.get("/settings")
def get_settings(user: User = Depends(current_user), db: Session = Depends(get_db)):
    return settings_out(settings_of(db, user))


@router.patch("/settings")
def patch_settings(body: SettingsIn, user: User = Depends(real_user), db: Session = Depends(get_db)):
    st = settings_of(db, user)
    data = body.model_dump(exclude_unset=True)
    if "capture_interval_s" in data and data["capture_interval_s"] not in (5, 10, 15, 30, 60, 120, 300):
        raise HTTPException(422, "Invalid capture interval")
    for k, v in data.items():
        if v is not None:
            setattr(st, k, v)
    log_event(db, user.id, "privacy", "Settings updated: " + ", ".join(k.replace("_", " ") for k in data))
    db.commit()
    if "retention_days" in data:
        from ..services.retention import purge_user
        purge_user(db, user)
    return settings_out(st)


@router.post("/settings/camera-consent")
def camera_consent(revoke: bool = False, user: User = Depends(real_user), db: Session = Depends(get_db)):
    st = settings_of(db, user)
    now = datetime.now(timezone.utc)
    st.camera_consent_at = None if revoke else now
    stopped = 0
    if revoke:   # revoking consent ends every running or paused session immediately
        for s in db.scalars(select(MonitoringSession).join(Room).where(
                Room.user_id == user.id, MonitoringSession.status != "stopped")):
            s.status, s.ended_at, s.end_reason = "stopped", now, "consent revoked"
            stopped += 1
    log_event(db, user.id, "privacy", "Camera consent " + ("revoked" if revoke else "granted")
              + (f"; stopped {stopped} monitoring session(s)" if stopped else ""))
    db.commit()
    return settings_out(st)


# ---------------- images (token in query: <img> cannot send headers) ----------------
def _send(key: str | None):
    p = storage.path(key) if key else None
    if not p:
        raise HTTPException(404, "Image file missing (it may have been deleted by retention).")
    media = "image/svg+xml" if p.suffix == ".svg" else "image/jpeg"
    return FileResponse(p, media_type=media, headers={"Cache-Control": "private, no-cache",   # revalidate (ETag): never a stale photo
                                                       "X-Content-Type-Options": "nosniff"})


@router.get("/images/{cap_id}")
def image(cap_id: int, t: str, variant: str = "full", db: Session = Depends(get_db)):
    user = user_from_query_token(t, db)
    c = own_capture(db, user, cap_id)
    return _send(c.thumb_key if variant == "thumb" and c.thumb_key else c.storage_key)


@router.get("/references/{ref_id}/image")
def reference_image(ref_id: int, t: str, db: Session = Depends(get_db)):
    user = user_from_query_token(t, db)
    r = db.get(ReferenceImage, ref_id)
    if not r or r.obj.user_id != user.id:
        raise HTTPException(404, "Reference not found")
    return _send(r.storage_key)


# ---------------- meta & dashboard ----------------
@router.get("/meta")
def meta():
    st = detector.status()
    return {"detector": st, "embedder": {"available": embedder.available},
            "belongings": [{"id": c, "label": display_name(c)} for c in BELONGINGS],
            "intervals": [5, 10, 15, 30, 60, 120, 300], "version": "1.0.0"}


@router.get("/dashboard")
def dashboard(user: User = Depends(current_user), db: Session = Depends(get_db)):
    room_ids = list(db.scalars(select(Room.id).where(Room.user_id == user.id)))
    n_caps = db.scalar(select(func.count(CapturedImage.id)).where(CapturedImage.room_id.in_(room_ids))) or 0
    n_dets = db.scalar(select(func.count(Detection.id)).where(Detection.room_id.in_(room_ids),
                                                              Detection.category.in_(BELONGINGS))) or 0
    n_objs = db.scalar(select(func.count(RegisteredObject.id)).where(RegisteredObject.user_id == user.id)) or 0
    recent = db.execute(
        select(Sighting, Detection, CapturedImage, RegisteredObject)
        .join(Detection, Sighting.detection_id == Detection.id)
        .join(CapturedImage, Detection.image_id == CapturedImage.id)
        .join(RegisteredObject, Sighting.object_id == RegisteredObject.id)
        .where(RegisteredObject.user_id == user.id, Sighting.verdict.in_(("match", "category")))
        .order_by(Detection.detected_at.desc()).limit(10)).all()
    rooms = {r.id: r.name for r in db.scalars(select(Room).where(Room.user_id == user.id))}
    recent_cats = db.execute(
        select(Detection, CapturedImage).join(CapturedImage, Detection.image_id == CapturedImage.id)
        .where(Detection.room_id.in_(room_ids), Detection.category.in_(BELONGINGS), Detection.confidence >= 0.35)
        .order_by(Detection.detected_at.desc()).limit(40)).all()
    seen, recent_detected = set(), []
    for d, c in recent_cats:
        if d.category in seen:
            continue
        seen.add(d.category)
        recent_detected.append({"category": d.category, "label": display_name(d.category), "room_name": rooms.get(d.room_id),
                                "seen_at": iso(d.detected_at), "capture_id": c.id, "confidence": d.confidence,
                                "box": [d.x1, d.y1, d.x2, d.y2], "w": c.width, "h": c.height})
    return {
        "counts": {"rooms": len(room_ids), "captures": n_caps, "belonging_detections": n_dets, "objects": n_objs},
        "recent_sightings": [{"object_id": o.id, "object_name": o.name, "room_name": rooms.get(d.room_id),
                              "seen_at": iso(d.detected_at), "capture_id": c.id, "position": d.position_text,
                              "verdict": s.verdict, "score": s.score, "box": [d.x1, d.y1, d.x2, d.y2],
                              "w": c.width, "h": c.height}
                             for s, d, c, o in recent],
        "recent_detected": recent_detected[:8],
    }
