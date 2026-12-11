"""Password hashing (PBKDF2-SHA256, stdlib) and JWT bearer tokens."""
from __future__ import annotations

import base64
import hashlib
import hmac
import os
from datetime import datetime, timedelta, timezone

import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from .config import SECRET_KEY, TOKEN_TTL_HOURS
from .db import get_db
from .models import User

_ITER = 390_000
_bearer = HTTPBearer(auto_error=False)


def hash_password(pw: str) -> str:
    salt = os.urandom(16)
    dk = hashlib.pbkdf2_hmac("sha256", pw.encode(), salt, _ITER)
    return f"pbkdf2${_ITER}${base64.b64encode(salt).decode()}${base64.b64encode(dk).decode()}"


def verify_password(pw: str, stored: str) -> bool:
    try:
        _, it, salt_b64, dk_b64 = stored.split("$")
        dk = hashlib.pbkdf2_hmac("sha256", pw.encode(), base64.b64decode(salt_b64), int(it))
        return hmac.compare_digest(dk, base64.b64decode(dk_b64))
    except Exception:
        return False


def create_token(user_id: int) -> str:
    now = datetime.now(timezone.utc)
    return jwt.encode({"sub": str(user_id), "iat": now, "exp": now + timedelta(hours=TOKEN_TTL_HOURS)},
                      SECRET_KEY, algorithm="HS256")


def _user_from_token(token: str, db: Session) -> User:
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=["HS256"])
        user = db.get(User, int(payload["sub"]))
        # ids can be reused after an account is deleted: a token older than the account is not its token
        if user is not None and payload.get("iat", 0) + 1 < user.created_at.timestamp():
            user = None
    except Exception:
        user = None
    if not user:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Session expired. Please sign in again.")
    return user


def current_user(creds: HTTPAuthorizationCredentials | None = Depends(_bearer),
                 db: Session = Depends(get_db)) -> User:
    if not creds:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Not signed in.")
    return _user_from_token(creds.credentials, db)


def user_from_query_token(token: str, db: Session) -> User:
    """Image URLs are loaded by <img> tags, which cannot send headers; they carry ?t=<token>."""
    return _user_from_token(token, db)


def real_user(user: User = Depends(current_user)) -> User:
    """Endpoints that touch a real camera or real history are not available in demo mode."""
    if user.is_demo:
        raise HTTPException(status.HTTP_403_FORBIDDEN,
                            "This is the demo environment. Create an account to monitor your own rooms.")
    return user
