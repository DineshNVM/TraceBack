"""Runtime configuration. Everything can be overridden with RR_* environment variables."""
from __future__ import annotations

import os
import secrets
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]            # repo root
DATA_DIR = Path(os.getenv("RR_DATA_DIR", ROOT / "data"))
MODELS_DIR = Path(os.getenv("RR_MODELS_DIR", ROOT / "models"))
IMAGES_DIR = DATA_DIR / "images"
DATABASE_URL = os.getenv("RR_DATABASE_URL", f"sqlite:///{(DATA_DIR / 'roomrecall.db').as_posix()}")
CORS_ORIGINS = [o for o in os.getenv("RR_CORS_ORIGINS", "http://localhost:5199,http://127.0.0.1:5199").split(",") if o]

DATA_DIR.mkdir(parents=True, exist_ok=True)
IMAGES_DIR.mkdir(parents=True, exist_ok=True)


def _secret_key() -> str:
    env = os.getenv("RR_SECRET_KEY")
    if env:
        return env
    f = DATA_DIR / ".secret_key"
    if not f.exists():
        f.write_text(secrets.token_urlsafe(48))
        try:
            os.chmod(f, 0o600)
        except OSError:
            pass
    return f.read_text().strip()


SECRET_KEY = _secret_key()
TOKEN_TTL_HOURS = int(os.getenv("RR_TOKEN_TTL_HOURS", "168"))

# Upload limits / image handling
MAX_UPLOAD_BYTES = int(os.getenv("RR_MAX_UPLOAD_BYTES", str(12 * 1024 * 1024)))
MAX_IMAGE_SIDE = 1600          # captures are downscaled to this before storage
THUMB_SIDE = 480

# Vision thresholds (tuned conservatively: better to say "not sure" than invent a sighting)
DETECT_CONF = float(os.getenv("RR_DETECT_CONF", "0.25"))
RELIABLE_CONF = 0.40           # a generic category sighting below this is "uncertain"
MATCH_STRONG = 0.66            # personal-object recognition score for a confident match
MATCH_POSSIBLE = 0.50          # below this a candidate is not attributed to the object
DUPLICATE_HASH_DISTANCE = 4    # 64-bit dHash distance under which a frame counts as unchanged
