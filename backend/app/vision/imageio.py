"""Safe image decoding / encoding helpers."""
from __future__ import annotations

import cv2
import numpy as np


class BadImage(ValueError):
    pass


ALLOWED_MAGIC = (b"\xff\xd8\xff", b"\x89PNG", b"RIFF", b"GIF8", b"BM")


def decode(data: bytes, max_side: int | None = None) -> np.ndarray:
    if not data or not data.startswith(ALLOWED_MAGIC):
        raise BadImage("Unsupported or corrupt image. Use JPEG, PNG, WebP, GIF or BMP.")
    arr = np.frombuffer(data, np.uint8)
    img = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if img is None or img.size == 0:
        raise BadImage("The image could not be decoded (corrupt or truncated).")
    h, w = img.shape[:2]
    if h < 32 or w < 32:
        raise BadImage("Image is too small to analyse.")
    if h * w > 60_000_000:
        raise BadImage("Image is too large.")
    if max_side and max(h, w) > max_side:
        s = max_side / max(h, w)
        img = cv2.resize(img, (int(w * s), int(h * s)), interpolation=cv2.INTER_AREA)
    return img


def encode_jpeg(img: np.ndarray, quality: int = 82) -> bytes:
    ok, buf = cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, int(quality), cv2.IMWRITE_JPEG_OPTIMIZE, 1])
    if not ok:
        raise BadImage("Could not encode image")
    return buf.tobytes()   # re-encoding also strips EXIF/GPS metadata


def thumbnail(img: np.ndarray, side: int) -> np.ndarray:
    h, w = img.shape[:2]
    s = side / max(h, w)
    return cv2.resize(img, (max(1, int(w * s)), max(1, int(h * s))), interpolation=cv2.INTER_AREA) if s < 1 else img


def dhash(img: np.ndarray) -> str:
    g = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    small = cv2.resize(g, (9, 8), interpolation=cv2.INTER_AREA)
    bits = (small[:, 1:] > small[:, :-1]).flatten()
    return f"{int(''.join('1' if b else '0' for b in bits), 2):016x}"


def hamming(a: str, b: str) -> int:
    return bin(int(a, 16) ^ int(b, 16)).count("1")


def signature(img: np.ndarray) -> np.ndarray:
    """Small blurred colour (Lab) frame used to detect unchanged scenes (much cheaper than running YOLO).
    Colour matters: a red object on a dark-grey surface barely changes brightness."""
    small = cv2.resize(img, (160, 120), interpolation=cv2.INTER_AREA)
    small = cv2.GaussianBlur(small, (3, 3), 0)
    return cv2.cvtColor(small, cv2.COLOR_BGR2LAB)


def changed_fraction(a: np.ndarray, b: np.ndarray) -> float:
    """Fraction of pixels that changed noticeably in any Lab channel.
    Global per-channel drift (auto exposure / white balance) is removed first."""
    a32, b32 = a.astype(np.float32), b.astype(np.float32)
    b32 += a32.mean(axis=(0, 1)) - b32.mean(axis=(0, 1))
    return float((np.abs(a32 - b32).max(axis=2) > 16).mean())
