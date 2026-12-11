from __future__ import annotations

from sqlalchemy.orm import Session

from ..models import ActivityEvent


def log_event(db: Session, user_id: int, kind: str, message: str, room_id: int | None = None, **data) -> None:
    db.add(ActivityEvent(user_id=user_id, room_id=room_id, kind=kind, message=message[:300], data=data))
