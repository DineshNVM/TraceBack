"""
YOLO object detector running on OpenCV DNN (ONNX).

- Loaded once, lazily, and shared (model lifecycle: one instance per process).
- Inference is serialised with a lock: cv2.dnn.Net is not thread-safe.
- Prefers models/detector.onnx (YOLO-World v2 with TraceBack's household vocabulary),
  falls back to models/detector_coco.onnx (YOLO11s, 80 COCO classes).
"""
from __future__ import annotations

import json
import logging
import threading
import time
from dataclasses import dataclass, replace
from pathlib import Path

import cv2
import numpy as np

from ..config import MODELS_DIR
from .taxonomy import COCO_MAP, COCO_OWNED

log = logging.getLogger("roomrecall.detector")


@dataclass
class Box:
    category: str
    confidence: float
    x1: float  # normalised 0..1
    y1: float
    x2: float
    y2: float
    source: str = ""
    note: str = ""

    @property
    def area(self) -> float:
        return max(0.0, self.x2 - self.x1) * max(0.0, self.y2 - self.y1)


class DetectorUnavailable(RuntimeError):
    pass


class _Model:
    """One ONNX YOLO model + its label map."""

    def __init__(self, onnx: Path, meta: Path, is_coco: bool) -> None:
        info = json.loads(meta.read_text())
        self.net = cv2.dnn.readNetFromONNX(str(onnx))
        self.net.setPreferableBackend(cv2.dnn.DNN_BACKEND_OPENCV)
        self.net.setPreferableTarget(cv2.dnn.DNN_TARGET_CPU)
        raw = list(info["labels"])
        per_class = [COCO_MAP.get(l, "") if is_coco else l for l in raw]
        # several prompts may share one label (e.g. "airpods case" and "earbuds" → earphones):
        # their scores are merged by max, so each label competes once
        self.labels = list(dict.fromkeys(per_class))
        self._groups = [np.array([i for i, l in enumerate(per_class) if l == lab]) for lab in self.labels]
        self.imgsz = int(info.get("imgsz", 640))
        self.name = info.get("model", onnx.stem)
        self.is_coco = is_coco
        self.net.setInput(np.zeros((1, 3, self.imgsz, self.imgsz), np.float32))   # warm-up
        self.net.forward()

    def run(self, bgr: np.ndarray, conf_thres: float, iou_thres: float) -> list[Box]:
        h, w = bgr.shape[:2]
        s = self.imgsz
        r = min(s / w, s / h)
        nw, nh = int(round(w * r)), int(round(h * r))
        px, py = (s - nw) // 2, (s - nh) // 2
        canvas = np.full((s, s, 3), 114, np.uint8)
        canvas[py:py + nh, px:px + nw] = cv2.resize(bgr, (nw, nh), interpolation=cv2.INTER_LINEAR)
        blob = cv2.dnn.blobFromImage(canvas, 1 / 255.0, (s, s), swapRB=True, crop=False)
        self.net.setInput(blob)
        pred = np.squeeze(self.net.forward(), 0)            # (4+nc, N)
        if pred.shape[0] > pred.shape[1]:
            pred = pred.T
        boxes_xywh, scores_all = pred[:4].T, pred[4:].T
        if len(self._groups) != scores_all.shape[1]:
            scores_all = np.stack([scores_all[:, g].max(1) for g in self._groups], 1)
        cls = scores_all.argmax(1)
        conf = scores_all[np.arange(len(cls)), cls]
        keep = conf >= conf_thres
        boxes_xywh, cls, conf = boxes_xywh[keep], cls[keep], conf[keep]
        if len(conf) == 0:
            return []
        cx, cy, bw, bh = boxes_xywh.T
        rects = np.stack([(cx - bw / 2 - px) / r, (cy - bh / 2 - py) / r, bw / r, bh / r], 1)
        idx = cv2.dnn.NMSBoxesBatched(rects.tolist(), conf.tolist(), cls.tolist(), conf_thres, iou_thres)
        idx = np.array(idx).flatten() if len(idx) else np.array([], int)
        out: list[Box] = []
        for i in idx:
            label = self.labels[int(cls[i])] if int(cls[i]) < len(self.labels) else ""
            if not label:
                continue
            bx, by, bww, bhh = rects[i]
            b = Box(label, float(conf[i]),
                    float(np.clip(bx / w, 0, 1)), float(np.clip(by / h, 0, 1)),
                    float(np.clip((bx + bww) / w, 0, 1)), float(np.clip((by + bhh) / h, 0, 1)),
                    source="coco" if self.is_coco else "world")
            if b.area > 0.00005:
                out.append(b)
        return out




class Detector:
    """
    Ensemble detector:
      1. YOLO11 (COCO)          — accurate on common objects (phone, laptop, remote, scissors, cup …)
      2. YOLO-World (open vocab) — adds what COCO cannot see (headphones, wallet, keys, glasses, pen …)
      3. CLIP verifier           — second opinion on every belonging; fixes look-alike confusions
    Each part is optional; whatever is installed in models/ is used.
    """

    def __init__(self) -> None:
        self._world: _Model | None = None
        self._coco: _Model | None = None
        self._lock = threading.Lock()
        self._tried = False
        self._load_error: str | None = None
        self.name = "none"

    def load(self) -> None:
        if self._tried:
            return
        with self._lock:
            if self._tried:
                return
            self._tried = True
            errors = []
            for attr, onnx, meta, is_coco in (
                ("_world", MODELS_DIR / "detector.onnx", MODELS_DIR / "detector.json", False),
                ("_coco", MODELS_DIR / "detector_coco.onnx", MODELS_DIR / "detector_coco.json", True),
            ):
                if not onnx.exists() or not meta.exists():
                    continue
                try:
                    m = _Model(onnx, meta, is_coco)
                    setattr(self, attr, m)
                    log.info("Loaded detector %s (%d classes)", m.name, len([l for l in m.labels if l]))
                except Exception as e:  # pragma: no cover - depends on local files
                    errors.append(f"{onnx.name}: {e}")
                    log.exception("Failed loading %s", onnx)
            from .verifier import verifier
            verifier.load()
            parts = [m.name for m in (self._coco, self._world) if m]
            if verifier.available:
                parts.append("clip-verifier")
            self.name = "+".join(parts) if parts else "none"
            if not (self._world or self._coco):
                self._load_error = "; ".join(errors) or "No model found in models/. Run scripts/export_models.py (see README)."

    @property
    def available(self) -> bool:
        self.load()
        return bool(self._world or self._coco)

    def status(self) -> dict:
        labels: set[str] = set()
        for m in (self._world, self._coco):
            if m:
                labels |= {l for l in m.labels if l}
        from .verifier import verifier
        return {"available": self.available, "model": self.name, "classes": sorted(labels), "error": self._load_error,
                "components": {"coco": self._coco.name if self._coco else None,
                               "open_vocabulary": self._world.name if self._world else None,
                               "verifier": verifier.available}}

    # ---- inference -------------------------------------------------------
    def detect(self, bgr: np.ndarray, conf_thres: float | None = None, iou_thres: float = 0.5,
               verify: bool = True) -> tuple[list[Box], float]:
        if not self.available:
            raise DetectorUnavailable(self._load_error or "detector unavailable")
        t0 = time.perf_counter()
        with self._lock:
            ct = min(COCO_CONF, conf_thres) if conf_thres else COCO_CONF
            wt = min(WORLD_CONF, conf_thres) if conf_thres else WORLD_CONF
            coco = self._coco.run(bgr, ct, iou_thres) if self._coco else []
            world = self._world.run(bgr, wt, iou_thres) if self._world else []
        from .verifier import verifier
        use_ver = verify and verifier.available
        boxes = list(coco)
        for b in world:
            if self._coco and b.category in COCO_OWNED:
                # COCO model is authoritative here; accept the open-vocab box only if it is confident
                # and the COCO model saw nothing at that spot.
                if b.confidence < WORLD_OWNED_MIN or any(_iou(b, c) > 0.3 for c in coco):
                    continue
                boxes.append(b)
                continue
            # A class COCO does not know (pen, wallet, keys, headphones …): the COCO model often labels
            # such an object with its nearest class (pen → scissors, wallet → phone). Resolve the clash.
            rivals = [c for c in boxes if c.source == "coco" and _iou(b, c) > 0.45]
            for c in rivals:
                winner = None
                if use_ver:
                    pick = verifier.choose(bgr, b, [b.category, c.category])
                    if pick:
                        winner = b if pick[0] == b.category else c
                if winner is None:   # no verifier / crop too small: trust the specific open-vocab class if plausible
                    winner = b if b.confidence >= 0.3 else c
                if winner is b:
                    boxes.remove(c)
                    b = replace(b, confidence=max(b.confidence, c.confidence),
                                note=f"{c.category} (COCO) resolved as {b.category}")
                else:
                    b = None
                    break
            if b is not None:
                boxes.append(b)
        if use_ver:
            boxes = verifier.refine(bgr, boxes)
        boxes = _cross_class_suppress(boxes, 0.55)
        if conf_thres:
            boxes = [b for b in boxes if b.confidence >= conf_thres]
        boxes.sort(key=lambda b: -b.confidence)
        return boxes, (time.perf_counter() - t0) * 1000


COCO_CONF = 0.25
WORLD_CONF = 0.20
WORLD_OWNED_MIN = 0.45


def _iou(a: Box, b: Box) -> float:
    ix = max(0.0, min(a.x2, b.x2) - max(a.x1, b.x1))
    iy = max(0.0, min(a.y2, b.y2) - max(a.y1, b.y1))
    inter = ix * iy
    u = a.area + b.area - inter
    return inter / u if u > 0 else 0.0


def _cross_class_suppress(boxes: list[Box], thr: float = 0.8) -> list[Box]:
    """Open-vocabulary models sometimes give one object two labels (bag/backpack). Keep the stronger."""
    boxes = sorted(boxes, key=lambda b: -b.confidence)
    kept: list[Box] = []
    for b in boxes:
        if all(_iou(b, k) < thr for k in kept):
            kept.append(b)
    return kept


detector = Detector()
