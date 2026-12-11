"""Image retention: delete captures older than each user's retention window."""
from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import SessionLocal
from ..models import CapturedImage, Room, User
from ..storage import storage
from .activity import log_event

log = logging.getLogger("roomrecall.retention")


def purge_user(db: Session, user: User) -> int:
    if user.is_demo or not user.settings or user.settings.retention_days <= 0:
        return 0
    cutoff = datetime.now(timezone.utc) - timedelta(days=user.settings.retention_days)
    caps = db.scalars(select(CapturedImage).join(Room).where(Room.user_id == user.id,
                                                             CapturedImage.captured_at < cutoff)).all()
    keys = [k for c in caps for k in (c.storage_key, c.thumb_key) if k]
    for c in caps:
        db.delete(c)
    if caps:
        log_event(db, user.id, "privacy", f"Retention: {len(caps)} capture(s) older than "
                                          f"{user.settings.retention_days} days deleted")
    db.commit()
    for k in keys:
        storage.delete(k)
    return len(caps)


def purge_all() -> None:
    with SessionLocal() as db:
        for u in db.scalars(select(User).where(User.is_demo.is_(False))).all():
            try:
                purge_user(db, u)
            except Exception:  # pragma: no cover
                log.exception("retention failed for user %s", u.id)
                db.rollback()


async def retention_loop(every_s: int = 3600) -> None:
    while True:
        await asyncio.to_thread(purge_all)
        await asyncio.sleep(every_s)
