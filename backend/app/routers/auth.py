from __future__ import annotations

import re

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import CapturedImage, ReferenceImage, RegisteredObject, Room, User, UserSettings
from ..security import create_token, current_user, hash_password, real_user, verify_password
from ..storage import storage
from .common import iso

router = APIRouter(prefix="/api/auth", tags=["auth"])
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
DEMO_EMAIL = "demo@roomrecall.local"


class RegisterIn(BaseModel):
    email: str = Field(max_length=255)
    password: str = Field(min_length=8, max_length=200)
    name: str = Field(default="", max_length=120)


class LoginIn(BaseModel):
    email: str
    password: str


class MeIn(BaseModel):
    name: str = Field(max_length=120)


def user_out(u: User) -> dict:
    return {"id": u.id, "email": u.email, "name": u.name, "is_demo": u.is_demo, "created_at": iso(u.created_at)}


@router.post("/register")
def register(body: RegisterIn, db: Session = Depends(get_db)):
    email = body.email.strip().lower()
    if not EMAIL_RE.match(email) or email == DEMO_EMAIL:
        raise HTTPException(422, "Please enter a valid email address.")
    if db.scalar(select(User).where(User.email == email)):
        raise HTTPException(409, "An account with this email already exists.")
    u = User(email=email, name=body.name.strip() or email.split("@")[0], password_hash=hash_password(body.password))
    u.settings = UserSettings()
    db.add(u)
    db.commit()
    return {"token": create_token(u.id), "user": user_out(u)}


@router.post("/login")
def login(body: LoginIn, db: Session = Depends(get_db)):
    u = db.scalar(select(User).where(User.email == body.email.strip().lower()))
    if not u or u.is_demo or not verify_password(body.password, u.password_hash):
        raise HTTPException(401, "Incorrect email or password.")
    return {"token": create_token(u.id), "user": user_out(u)}


@router.post("/demo")
def demo(db: Session = Depends(get_db)):
    from ..demo.seed import ensure_demo
    u = ensure_demo(db)
    return {"token": create_token(u.id), "user": user_out(u)}


@router.get("/me")
def me(user: User = Depends(current_user)):
    return user_out(user)


@router.patch("/me")
def update_me(body: MeIn, user: User = Depends(real_user), db: Session = Depends(get_db)):
    user.name = body.name.strip()
    db.commit()
    return user_out(user)


@router.delete("/me")
def delete_me(user: User = Depends(real_user), db: Session = Depends(get_db)):
    keys = [k for c in db.scalars(select(CapturedImage).join(Room).where(Room.user_id == user.id))
            for k in (c.storage_key, c.thumb_key) if k]
    keys += [r.storage_key for r in db.scalars(select(ReferenceImage).join(RegisteredObject)
                                                .where(RegisteredObject.user_id == user.id))]
    db.delete(user)
    db.commit()
    for k in keys:
        storage.delete(k)
    return {"ok": True}
