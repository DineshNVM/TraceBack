"""
Database schema.

Portable SQLAlchemy 2.0 types only (no SQLite-specific features), so moving to
PostgreSQL is a matter of changing RR_DATABASE_URL.

Core chain:  User -> Room -> CapturedImage -> Detection (bbox + confidence)
                                              +-> Sighting (Detection attributed to a RegisteredObject)
Every row carries user_id (directly or through its room) for strict per-user isolation.
"""
from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy import (
    JSON, TypeDecorator, Boolean, DateTime, Float, ForeignKey, Index, Integer, LargeBinary, String, Text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .db import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class TZDateTime(TypeDecorator):
    """Always timezone-aware UTC. SQLite has no timezone support, so values are stored as
    naive UTC and the tzinfo is re-attached on load (works unchanged on PostgreSQL)."""
    impl = DateTime(timezone=True)
    cache_ok = True

    def process_bind_param(self, value, dialect):
        if value is not None and value.tzinfo is not None:
            value = value.astimezone(timezone.utc)
            if dialect.name == "sqlite":
                value = value.replace(tzinfo=None)
        return value

    def process_result_value(self, value, dialect):
        if value is not None and value.tzinfo is None:
            value = value.replace(tzinfo=timezone.utc)
        return value


class User(Base):
    __tablename__ = "users"
    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(120), default="")
    password_hash: Mapped[str] = mapped_column(String(255))
    is_demo: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(TZDateTime(), default=utcnow)

    rooms: Mapped[list[Room]] = relationship(back_populates="user", cascade="all, delete-orphan")
    settings: Mapped[UserSettings | None] = relationship(back_populates="user", uselist=False,
                                                          cascade="all, delete-orphan")


class UserSettings(Base):
    __tablename__ = "user_settings"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), unique=True)
    capture_interval_s: Mapped[int] = mapped_column(Integer, default=15)
    retention_days: Mapped[int] = mapped_column(Integer, default=14)   # 0 = keep forever
    store_full_resolution: Mapped[bool] = mapped_column(Boolean, default=False)
    jpeg_quality: Mapped[int] = mapped_column(Integer, default=82)
    skip_unchanged_frames: Mapped[bool] = mapped_column(Boolean, default=True)
    keep_frames_without_detections: Mapped[bool] = mapped_column(Boolean, default=True)
    min_confidence: Mapped[float] = mapped_column(Float, default=0.25)
    camera_consent_at: Mapped[datetime | None] = mapped_column(TZDateTime(), nullable=True)
    user: Mapped[User] = relationship(back_populates="settings")


class Room(Base):
    __tablename__ = "rooms"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(80))
    kind: Mapped[str] = mapped_column(String(32), default="custom")  # bedroom, living, study, kitchen, office, custom
    capture_interval_s: Mapped[int | None] = mapped_column(Integer, nullable=True)  # None -> user default
    created_at: Mapped[datetime] = mapped_column(TZDateTime(), default=utcnow)

    user: Mapped[User] = relationship(back_populates="rooms")
    cameras: Mapped[list[Camera]] = relationship(back_populates="room", cascade="all, delete-orphan")
    captures: Mapped[list[CapturedImage]] = relationship(back_populates="room", cascade="all, delete-orphan")
    sessions: Mapped[list[MonitoringSession]] = relationship(back_populates="room", cascade="all, delete-orphan")


class Camera(Base):
    """A camera bound to a room. 'browser' cameras are driven by the web client;
    'stream' (RTSP/HTTP) is reserved for a future server-side capture worker."""
    __tablename__ = "cameras"
    id: Mapped[int] = mapped_column(primary_key=True)
    room_id: Mapped[int] = mapped_column(ForeignKey("rooms.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(16), default="browser")
    label: Mapped[str] = mapped_column(String(160), default="Camera")
    device_key: Mapped[str | None] = mapped_column(String(128), nullable=True)  # browser deviceId (opaque)
    stream_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    last_seen_at: Mapped[datetime | None] = mapped_column(TZDateTime(), nullable=True)
    created_at: Mapped[datetime] = mapped_column(TZDateTime(), default=utcnow)
    room: Mapped[Room] = relationship(back_populates="cameras")


class MonitoringSession(Base):
    __tablename__ = "monitoring_sessions"
    id: Mapped[int] = mapped_column(primary_key=True)
    room_id: Mapped[int] = mapped_column(ForeignKey("rooms.id", ondelete="CASCADE"), index=True)
    camera_id: Mapped[int | None] = mapped_column(ForeignKey("cameras.id", ondelete="SET NULL"), nullable=True)
    status: Mapped[str] = mapped_column(String(16), default="active")  # active | paused | stopped
    interval_s: Mapped[int] = mapped_column(Integer, default=15)
    started_at: Mapped[datetime] = mapped_column(TZDateTime(), default=utcnow)
    ended_at: Mapped[datetime | None] = mapped_column(TZDateTime(), nullable=True)
    last_capture_at: Mapped[datetime | None] = mapped_column(TZDateTime(), nullable=True)
    capture_count: Mapped[int] = mapped_column(Integer, default=0)
    skipped_count: Mapped[int] = mapped_column(Integer, default=0)
    end_reason: Mapped[str | None] = mapped_column(String(80), nullable=True)
    room: Mapped[Room] = relationship(back_populates="sessions")


class CapturedImage(Base):
    __tablename__ = "captured_images"
    id: Mapped[int] = mapped_column(primary_key=True)
    room_id: Mapped[int] = mapped_column(ForeignKey("rooms.id", ondelete="CASCADE"), index=True)
    session_id: Mapped[int | None] = mapped_column(ForeignKey("monitoring_sessions.id", ondelete="SET NULL"),
                                                   nullable=True)
    camera_id: Mapped[int | None] = mapped_column(ForeignKey("cameras.id", ondelete="SET NULL"), nullable=True)
    source: Mapped[str] = mapped_column(String(16), default="camera")  # camera | upload | demo
    storage_key: Mapped[str] = mapped_column(String(300))
    thumb_key: Mapped[str | None] = mapped_column(String(300), nullable=True)
    width: Mapped[int] = mapped_column(Integer)
    height: Mapped[int] = mapped_column(Integer)
    dhash: Mapped[str | None] = mapped_column(String(16), nullable=True)
    captured_at: Mapped[datetime] = mapped_column(TZDateTime(), default=utcnow, index=True)
    # When later frames were identical (skipped as duplicates) the scene was re-confirmed:
    confirmed_until: Mapped[datetime | None] = mapped_column(TZDateTime(), nullable=True)
    status: Mapped[str] = mapped_column(String(16), default="processed")  # processed | failed
    model_name: Mapped[str | None] = mapped_column(String(64), nullable=True)
    inference_ms: Mapped[float | None] = mapped_column(Float, nullable=True)
    room: Mapped[Room] = relationship(back_populates="captures")
    detections: Mapped[list[Detection]] = relationship(back_populates="image", cascade="all, delete-orphan")

    __table_args__ = (Index("ix_capture_room_time", "room_id", "captured_at"),)


class Detection(Base):
    """One detector output: category + bounding box (normalised 0..1, x1,y1,x2,y2) + confidence."""
    __tablename__ = "detections"
    id: Mapped[int] = mapped_column(primary_key=True)
    image_id: Mapped[int] = mapped_column(ForeignKey("captured_images.id", ondelete="CASCADE"), index=True)
    room_id: Mapped[int] = mapped_column(ForeignKey("rooms.id", ondelete="CASCADE"), index=True)
    category: Mapped[str] = mapped_column(String(40), index=True)
    confidence: Mapped[float] = mapped_column(Float)
    x1: Mapped[float] = mapped_column(Float)
    y1: Mapped[float] = mapped_column(Float)
    x2: Mapped[float] = mapped_column(Float)
    y2: Mapped[float] = mapped_column(Float)
    position_text: Mapped[str | None] = mapped_column(String(160), nullable=True)
    anchor: Mapped[str | None] = mapped_column(String(40), nullable=True)   # furniture it rests on/near
    embedding: Mapped[bytes | None] = mapped_column(LargeBinary, nullable=True)
    detected_at: Mapped[datetime] = mapped_column(TZDateTime(), default=utcnow, index=True)
    image: Mapped[CapturedImage] = relationship(back_populates="detections")
    sightings: Mapped[list[Sighting]] = relationship(back_populates="detection", cascade="all, delete-orphan")

    __table_args__ = (Index("ix_det_room_cat_time", "room_id", "category", "detected_at"),)


class RegisteredObject(Base):
    __tablename__ = "registered_objects"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(120))
    category: Mapped[str] = mapped_column(String(40))
    description: Mapped[str] = mapped_column(Text, default="")
    aliases: Mapped[list] = mapped_column(JSON, default=list)
    created_at: Mapped[datetime] = mapped_column(TZDateTime(), default=utcnow)
    references: Mapped[list[ReferenceImage]] = relationship(back_populates="obj", cascade="all, delete-orphan")
    sightings: Mapped[list[Sighting]] = relationship(back_populates="obj", cascade="all, delete-orphan")


class ReferenceImage(Base):
    __tablename__ = "reference_images"
    id: Mapped[int] = mapped_column(primary_key=True)
    object_id: Mapped[int] = mapped_column(ForeignKey("registered_objects.id", ondelete="CASCADE"), index=True)
    storage_key: Mapped[str] = mapped_column(String(300))
    crop_x1: Mapped[float] = mapped_column(Float, default=0.0)
    crop_y1: Mapped[float] = mapped_column(Float, default=0.0)
    crop_x2: Mapped[float] = mapped_column(Float, default=1.0)
    crop_y2: Mapped[float] = mapped_column(Float, default=1.0)
    crop_source: Mapped[str] = mapped_column(String(24), default="full")  # detector | full
    features: Mapped[bytes | None] = mapped_column(LargeBinary, nullable=True)  # packed feature bundle
    quality: Mapped[str] = mapped_column(String(16), default="ok")  # ok | weak
    created_at: Mapped[datetime] = mapped_column(TZDateTime(), default=utcnow)
    obj: Mapped[RegisteredObject] = relationship(back_populates="references")


class Sighting(Base):
    """A detection attributed to a registered personal object, with the recognition score."""
    __tablename__ = "sightings"
    id: Mapped[int] = mapped_column(primary_key=True)
    object_id: Mapped[int] = mapped_column(ForeignKey("registered_objects.id", ondelete="CASCADE"), index=True)
    detection_id: Mapped[int] = mapped_column(ForeignKey("detections.id", ondelete="CASCADE"), index=True)
    score: Mapped[float] = mapped_column(Float)
    verdict: Mapped[str] = mapped_column(String(16))  # match | possible | category
    method: Mapped[str] = mapped_column(String(40), default="embedding+color+orb")
    seen_at: Mapped[datetime] = mapped_column(TZDateTime(), default=utcnow, index=True)
    obj: Mapped[RegisteredObject] = relationship(back_populates="sightings")
    detection: Mapped[Detection] = relationship(back_populates="sightings")


class SearchHistory(Base):
    __tablename__ = "search_history"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    query: Mapped[str] = mapped_column(String(300))
    resolved_label: Mapped[str | None] = mapped_column(String(120), nullable=True)
    status: Mapped[str] = mapped_column(String(24))
    object_id: Mapped[int | None] = mapped_column(ForeignKey("registered_objects.id", ondelete="SET NULL"),
                                                  nullable=True)
    detection_id: Mapped[int | None] = mapped_column(ForeignKey("detections.id", ondelete="SET NULL"),
                                                     nullable=True)
    created_at: Mapped[datetime] = mapped_column(TZDateTime(), default=utcnow, index=True)


class ActivityEvent(Base):
    __tablename__ = "activity_events"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    room_id: Mapped[int | None] = mapped_column(ForeignKey("rooms.id", ondelete="SET NULL"), nullable=True)
    kind: Mapped[str] = mapped_column(String(32), index=True)  # capture, detection, monitoring, search, room, object, privacy
    message: Mapped[str] = mapped_column(String(300))
    data: Mapped[dict] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(TZDateTime(), default=utcnow, index=True)


# ---------------------------------------------------------------------------------------------
# IDs are never reused. SQLite hands out max(id)+1, so deleting the newest rows (e.g. a room)
# lets new rows take the same ids, and a browser that cached /api/images/19 would show the old
# photo under the new capture's boxes. A per-table high-water counter prevents any reuse.
# ---------------------------------------------------------------------------------------------
from sqlalchemy import event, text  # noqa: E402


class IdCounter(Base):
    __tablename__ = "id_counters"
    name: Mapped[str] = mapped_column(String(64), primary_key=True)
    value: Mapped[int] = mapped_column(Integer, default=0)


NO_REUSE = (Room, Camera, MonitoringSession, CapturedImage, Detection, RegisteredObject, ReferenceImage)


def _assign_id(mapper, connection, target) -> None:
    if getattr(target, "id", None) is not None:
        return
    t = mapper.local_table.name
    connection.execute(text("UPDATE id_counters SET value = value + 1 WHERE name = :n"), {"n": t})
    v = connection.execute(text("SELECT value FROM id_counters WHERE name = :n"), {"n": t}).scalar()
    if v is None:   # first use of this table: start above anything that exists
        v = (connection.execute(text(f"SELECT COALESCE(MAX(id), 0) FROM {t}")).scalar() or 0) + 1
        connection.execute(text("INSERT INTO id_counters (name, value) VALUES (:n, :v)"), {"n": t, "v": v})
    target.id = v


for _cls in NO_REUSE:
    event.listen(_cls, "before_insert", _assign_id)


def sync_id_counters(conn) -> None:
    """At startup: make sure every counter is at least the table's current max id."""
    for cls in NO_REUSE:
        t = cls.__tablename__
        mx = conn.execute(text(f"SELECT COALESCE(MAX(id), 0) FROM {t}")).scalar() or 0
        cur = conn.execute(text("SELECT value FROM id_counters WHERE name = :n"), {"n": t}).scalar()
        if cur is None:
            conn.execute(text("INSERT INTO id_counters (name, value) VALUES (:n, :v)"), {"n": t, "v": mx})
        elif cur < mx:
            conn.execute(text("UPDATE id_counters SET value = :v WHERE name = :n"), {"n": t, "v": mx})
