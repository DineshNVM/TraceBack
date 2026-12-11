"""
Capture pipeline: one photograph in, a stored visual memory out.

decode -> (skip if scene unchanged) -> detect -> spatial description -> features for belongings
       -> store image + thumbnail -> Detection rows -> recognise registered objects -> Sightings
"""
from __future__ import annotations

import threading
from datetime import datetime, timezone

from sqlalchemy.orm import Session

from ..config import MAX_IMAGE_SIDE, THUMB_SIDE
from ..models import CapturedImage, Detection, MonitoringSession, Room, User, UserSettings
from ..services.activity import log_event
from ..storage import storage
from . import features as F
from . import imageio, recognizer, spatial
from .detector import detector
from .taxonomy import ANCHORS, BELONGINGS, display_name

# Last processed frame signature per room (in-memory; a restart simply processes the next frame).
_last_sig: dict[int, tuple[object, int]] = {}
_sig_lock = threading.Lock()
UNCHANGED_FRACTION = 0.0015   # ~29 of 19,200 thumbnail pixels


def forget_room(room_id: int) -> None:
    with _sig_lock:
        _last_sig.pop(room_id, None)


def process_capture(db: Session, user: User, room: Room, data: bytes, *, source: str,
                    session: MonitoringSession | None = None, camera_id: int | None = None,
                    force: bool = False) -> dict:
    st: UserSettings = user.settings or UserSettings()
    img = imageio.decode(data, max_side=None if st.store_full_resolution else MAX_IMAGE_SIDE)
    now = datetime.now(timezone.utc)
    sig = imageio.signature(img)

    # 1) unchanged scene? don't store or re-run the model; extend the previous capture's confirmation window
    if st.skip_unchanged_frames and not force:
        with _sig_lock:
            prev = _last_sig.get(room.id)
        if prev is not None:
            frac = imageio.changed_fraction(prev[0], sig)
            if frac < UNCHANGED_FRACTION:
                prev_img = db.get(CapturedImage, prev[1])
                if prev_img is not None and prev_img.room_id == room.id:
                    prev_img.confirmed_until = now
                    if session:
                        session.skipped_count += 1
                        session.last_capture_at = now
                    db.commit()
                    return {"skipped": True, "reason": "unchanged", "changed_fraction": round(frac, 5),
                            "confirms_capture_id": prev_img.id}

    # 2) detect
    boxes, ms = detector.detect(img, conf_thres=max(0.05, min(0.9, st.min_confidence)))

    if not boxes and not st.keep_frames_without_detections:
        with _sig_lock:
            _last_sig.pop(room.id, None)
        return {"skipped": True, "reason": "no_detections"}

    # 3) store image + thumbnail (re-encoded JPEG: strips EXIF/GPS metadata)
    key = storage.put(imageio.encode_jpeg(img, st.jpeg_quality), f"u{user.id}/r{room.id}", "jpg")
    tkey = storage.put(imageio.encode_jpeg(imageio.thumbnail(img, THUMB_SIDE), 74), f"u{user.id}/r{room.id}/t", "jpg")
    h, w = img.shape[:2]
    cap = CapturedImage(room_id=room.id, session_id=session.id if session else None, camera_id=camera_id,
                        source=source, storage_key=key, thumb_key=tkey, width=w, height=h,
                        dhash=imageio.dhash(img), captured_at=now, model_name=detector.name,
                        inference_ms=round(ms, 1))
    db.add(cap)
    db.flush()

    frame, sightings = _record(db, user, room, cap, img, boxes, now)

    if session:
        session.capture_count += 1
        session.last_capture_at = now
    belongings = [d for d, _ in frame if d.category in BELONGINGS]
    if source == "upload" or belongings:
        names = ", ".join(sorted({display_name(d.category) for d in belongings})) or "no belongings"
        log_event(db, user.id, "capture", f"{room.name}: {len(belongings)} belonging(s) detected ({names})",
                  room_id=room.id, capture_id=cap.id, source=source)
    for sg in sightings:
        if sg.verdict == "match":
            log_event(db, user.id, "detection", f"{sg.obj.name} seen in {room.name}", room_id=room.id,
                      capture_id=cap.id, object_id=sg.object_id, score=sg.score)
    db.commit()
    with _sig_lock:
        _last_sig[room.id] = (sig, cap.id)

    return {
        "skipped": False, "capture_id": cap.id, "inference_ms": cap.inference_ms, "model": detector.name,
        "detections": [{"id": d.id, "category": d.category, "confidence": d.confidence,
                        "box": [d.x1, d.y1, d.x2, d.y2], "position": d.position_text} for d, _ in frame],
        "sightings": [{"object_id": s.object_id, "object_name": s.obj.name, "verdict": s.verdict,
                       "score": s.score, "detection_id": s.detection_id} for s in sightings],
    }


def _record(db: Session, user: User, room: Room, cap: CapturedImage, img, boxes, now):
    """Detection rows (+ spatial text and features) for one capture, then recognise registered objects."""
    frame: list[tuple[Detection, dict]] = []
    for b in boxes:
        text, anchor = spatial.describe(b, boxes) if b.category not in ANCHORS else (None, None)
        feats = F.describe(F.crop(img, b.x1, b.y1, b.x2, b.y2)) if b.category in BELONGINGS else {}
        d = Detection(image_id=cap.id, room_id=room.id, category=b.category, confidence=round(b.confidence, 4),
                      x1=b.x1, y1=b.y1, x2=b.x2, y2=b.y2, position_text=text, anchor=anchor,
                      embedding=F.pack(feats) if feats else None, detected_at=now)
        db.add(d)
        frame.append((d, feats))
    db.flush()
    sightings = recognizer.match_frame(db, recognizer.load_profiles(db, user.id), frame)
    return frame, sightings


def reanalyse_capture(db: Session, user: User, cap: CapturedImage) -> int:
    """Run the current models again on a stored photo, replacing its detections (and the sightings
    that came from them). Keeps the original capture time. Returns the new number of detections."""
    if cap.source == "demo":
        return len(cap.detections)
    st: UserSettings = user.settings or UserSettings()
    img = imageio.decode(storage.get(cap.storage_key))
    boxes, ms = detector.detect(img, conf_thres=max(0.05, min(0.9, st.min_confidence)))
    for d in list(cap.detections):
        db.delete(d)
    db.flush()
    frame, _ = _record(db, user, cap.room, cap, img, boxes, cap.captured_at)
    cap.model_name, cap.inference_ms = detector.name, round(ms, 1)
    db.commit()
    db.refresh(cap)
    return len(frame)
