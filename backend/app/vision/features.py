"""
Visual features for personal-belonging recognition.

A crop is described by three complementary signals:
  1. a deep embedding (MobileNetV3-Large / ImageNet, global-average-pooled, L2-normalised)
     -> overall appearance & shape;
  2. an HSV colour histogram (hue/saturation, centre-weighted) -> "black" vs "blue" wallet;
  3. ORB keypoint descriptors -> exact texture / logo / pattern evidence.

The three are fused in `similarity()` into a single score in [0, 1].
"""
from __future__ import annotations

import io
import logging
import threading

import cv2
import numpy as np

from ..config import MODELS_DIR

log = logging.getLogger("roomrecall.features")

_MEAN = np.array([0.485, 0.456, 0.406], np.float32)
_STD = np.array([0.229, 0.224, 0.225], np.float32)


class Embedder:
    def __init__(self) -> None:
        self._net = None
        self._lock = threading.Lock()
        self._tried = False

    def _load(self) -> None:
        if self._tried:
            return
        self._tried = True
        f = MODELS_DIR / "embedder.onnx"
        if f.exists():
            try:
                self._net = cv2.dnn.readNetFromONNX(str(f))
                log.info("Loaded embedder %s", f.name)
            except Exception:  # pragma: no cover
                log.exception("embedder load failed")

    @property
    def available(self) -> bool:
        self._load()
        return self._net is not None

    def embed(self, bgr: np.ndarray) -> np.ndarray | None:
        if not self.available:
            return None
        img = cv2.resize(bgr, (224, 224), interpolation=cv2.INTER_AREA)[:, :, ::-1].astype(np.float32) / 255.0
        img = (img - _MEAN) / _STD
        blob = img.transpose(2, 0, 1)[None].astype(np.float32)
        with self._lock:
            self._net.setInput(blob)
            v = self._net.forward().flatten()
        n = np.linalg.norm(v)
        return (v / n).astype(np.float32) if n > 0 else v.astype(np.float32)


embedder = Embedder()
_orb = cv2.ORB_create(nfeatures=400)


def crop(bgr: np.ndarray, x1: float, y1: float, x2: float, y2: float, pad: float = 0.06) -> np.ndarray:
    h, w = bgr.shape[:2]
    bw, bh = x2 - x1, y2 - y1
    X1 = int(max(0, (x1 - bw * pad) * w)); Y1 = int(max(0, (y1 - bh * pad) * h))
    X2 = int(min(w, (x2 + bw * pad) * w)); Y2 = int(min(h, (y2 + bh * pad) * h))
    if X2 - X1 < 4 or Y2 - Y1 < 4:
        return bgr
    return bgr[Y1:Y2, X1:X2]


def color_hist(bgr: np.ndarray) -> np.ndarray:
    hsv = cv2.cvtColor(bgr, cv2.COLOR_BGR2HSV)
    h, w = hsv.shape[:2]
    mask = np.zeros((h, w), np.uint8)   # centre-weighted: ignore the background around the object
    cv2.ellipse(mask, (w // 2, h // 2), (max(1, int(w * 0.42)), max(1, int(h * 0.42))), 0, 0, 360, 255, -1)
    hist = cv2.calcHist([hsv], [0, 1, 2], mask, [12, 6, 4], [0, 180, 0, 256, 0, 256])
    cv2.normalize(hist, hist, 1.0, 0, cv2.NORM_L1)
    return hist.flatten().astype(np.float32)


def orb_desc(bgr: np.ndarray) -> np.ndarray | None:
    g = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
    side = max(g.shape)
    if side < 160:   # upscale small crops so ORB finds keypoints
        g = cv2.resize(g, None, fx=160 / side, fy=160 / side, interpolation=cv2.INTER_CUBIC)
    _, d = _orb.detectAndCompute(g, None)
    return d


def describe(bgr: np.ndarray) -> dict:
    return {"emb": embedder.embed(bgr), "hist": color_hist(bgr), "orb": orb_desc(bgr)}


def pack(f: dict) -> bytes:
    buf = io.BytesIO()
    arrays = {k: v for k, v in f.items() if v is not None}
    np.savez_compressed(buf, **arrays)
    return buf.getvalue()


def unpack(b: bytes | None) -> dict:
    if not b:
        return {}
    with np.load(io.BytesIO(b), allow_pickle=False) as z:
        return {k: z[k] for k in z.files}


_bf = cv2.BFMatcher(cv2.NORM_HAMMING)


def _orb_score(a: np.ndarray | None, b: np.ndarray | None) -> float | None:
    if a is None or b is None or len(a) < 8 or len(b) < 8:
        return None
    try:
        pairs = _bf.knnMatch(a, b, k=2)
    except cv2.error:
        return None
    good = sum(1 for p in pairs if len(p) == 2 and p[0].distance < 0.75 * p[1].distance)
    return float(min(1.0, good / max(12.0, 0.12 * min(len(a), len(b)))))


def similarity(a: dict, b: dict) -> tuple[float, dict]:
    """Fused similarity in [0,1] plus the individual components (for transparency in the UI)."""
    parts: dict[str, float] = {}
    weights: dict[str, float] = {}
    if a.get("emb") is not None and b.get("emb") is not None:
        cos = float(np.dot(a["emb"], b["emb"]))
        parts["appearance"] = float(np.clip((cos - 0.30) / (0.85 - 0.30), 0, 1))
        weights["appearance"] = 0.6
    if a.get("hist") is not None and b.get("hist") is not None:
        bh = cv2.compareHist(a["hist"].astype(np.float32), b["hist"].astype(np.float32), cv2.HISTCMP_BHATTACHARYYA)
        parts["colour"] = float(np.clip(1.0 - bh, 0, 1))
        weights["colour"] = 0.28
    o = _orb_score(a.get("orb"), b.get("orb"))
    if o is not None:
        parts["texture"] = o
        weights["texture"] = 0.12
    if not weights:
        return 0.0, parts
    total = sum(weights.values())
    score = sum(parts[k] * weights[k] for k in weights) / total
    if "appearance" not in parts:      # without the deep embedding we are less sure: shrink towards 0
        score *= 0.8
    return float(score), parts
