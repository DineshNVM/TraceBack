"""Image storage abstraction. LocalStorage today; an S3/GCS implementation only needs these 4 methods."""
from __future__ import annotations

import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Protocol

from .config import IMAGES_DIR


class Storage(Protocol):
    def put(self, data: bytes, prefix: str, ext: str) -> str: ...
    def get(self, key: str) -> bytes: ...
    def path(self, key: str) -> Path | None: ...
    def delete(self, key: str) -> None: ...


class LocalStorage:
    def __init__(self, root: Path):
        self.root = root.resolve()

    def _resolve(self, key: str) -> Path:
        p = (self.root / key).resolve()
        if self.root not in p.parents:          # path traversal guard
            raise ValueError("invalid storage key")
        return p

    def put(self, data: bytes, prefix: str, ext: str) -> str:
        day = datetime.now(timezone.utc).strftime("%Y%m%d")
        key = f"{prefix}/{day}/{uuid.uuid4().hex}.{ext.lstrip('.')}"
        p = self._resolve(key)
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(data)
        return key

    def get(self, key: str) -> bytes:
        return self._resolve(key).read_bytes()

    def path(self, key: str) -> Path | None:
        p = self._resolve(key)
        return p if p.exists() else None

    def delete(self, key: str) -> None:
        try:
            self._resolve(key).unlink(missing_ok=True)
        except ValueError:
            pass


storage: Storage = LocalStorage(IMAGES_DIR)
