"""
CLIP label verifier: a zero-shot second opinion on every detected belonging.

Detectors confuse look-alike small objects (a phone held at an angle → "laptop", a pen → "scissors").
For each box we embed the (padded) crop with CLIP ViT-B/32 and compare it with text embeddings of
every TraceBack label plus a set of "not an object" prompts (person, hand, wall …). Then:

- strong disagreement  → relabel to the label CLIP is confident about (method recorded)
- crop looks like background/person and the detector was unsure → drop the box
- mild disagreement    → keep the label but lower the confidence (it will show as uncertain)
- agreement            → slightly raise the confidence

Optional: if models/verifier.onnx is missing, refine() returns the boxes unchanged.
"""
from __future__ import annotations

import json
import logging
import threading
from dataclasses import replace

import cv2
import numpy as np

from ..config import MODELS_DIR
from .taxonomy import ANCHORS, BELONGINGS, COCO_OWNED

log = logging.getLogger("roomrecall.verifier")

MEAN = np.array([0.48145466, 0.4578275, 0.40821073], np.float32)
STD = np.array([0.26862954, 0.26130258, 0.27577711], np.float32)
OTHER = "__other__"
MAX_CROPS = 14

# Tuned on a labelled COCO sample (see README → Detection accuracy).
MIN_SIDE_PX = 48       # smaller crops are too blurry for CLIP to judge
RELABEL_P = 0.55        # CLIP must be this sure of the new label among all belongings …
RELABEL_RATIO = 4.0     # … this many times surer than of the detector's label …
HEAD_TO_HEAD_P = 0.80   # … and win a two-label comparison against it this clearly
RELABEL_MAX_COCO_CONF = 0.60   # confident COCO boxes are only relabelled to a class COCO does not have …
HEAD_TO_HEAD_STRONG = 0.90
# COCO classes the COCO model falls back on for things it has no class for (a charger → "book", a watch or
# pen → "remote", earbuds case → "mouse"). Only these may be renamed to a non-COCO class when confident;
# a confident "phone" partly hidden by a hand must stay a phone.
COCO_STAND_INS = {"remote", "book", "mouse", "scissors", "toy", "clock"}
SMALL_UNVERIFIED_MIN_CONF = 0.35   # tiny boxes CLIP cannot check need this much detector confidence     # … and only when CLIP wins the head-to-head this clearly
DROP_OTHER_P = 0.85     # crop is background/person with this probability …
DROP_MAX_CONF = 0.40    # … and the detector was below this confidence
DISAGREE_P = 0.05       # detector label gets < this → small confidence penalty


class Verifier:
    def __init__(self) -> None:
        self._net = None
        self._text: np.ndarray | None = None
        self._labels: list[str] = []
        self._scale = 100.0
        self._lock = threading.Lock()
        self._tried = False
        self.error: str | None = None

    def load(self) -> None:
        if self._tried:
            return
        with self._lock:
            if self._tried:
                return
            self._tried = True
            onnx, meta, text = MODELS_DIR / "verifier.onnx", MODELS_DIR / "verifier.json", MODELS_DIR / "verifier_text.npy"
            if not (onnx.exists() and meta.exists() and text.exists()):
                self.error = "verifier.onnx not installed (optional)"
                return
            try:
                info = json.loads(meta.read_text())
                net = cv2.dnn.readNetFromONNX(str(onnx))
                net.setPreferableBackend(cv2.dnn.DNN_BACKEND_OPENCV)
                net.setPreferableTarget(cv2.dnn.DNN_TARGET_CPU)
                net.setInput(np.zeros((1, 3, 224, 224), np.float32))
                net.forward()
                self._net, self._labels = net, list(info["labels"])
                self._text = np.load(text).astype(np.float32)
                # one row per phrasing; older exports have one (averaged) row per label
                self._prompt_labels = list(info.get("prompt_labels") or self._labels)
                self._scale = float(info.get("logit_scale", 100.0))
                log.info("Loaded label verifier %s", info.get("model"))
            except Exception as e:  # pragma: no cover
                self.error = str(e)
                log.exception("Failed loading verifier")

    @property
    def available(self) -> bool:
        self.load()
        return self._net is not None

    # ------------------------------------------------------------------
    def _blob(self, bgr: np.ndarray, b) -> np.ndarray | None:
        h, w = bgr.shape[:2]
        x1, y1, x2, y2 = b.x1 * w, b.y1 * h, b.x2 * w, b.y2 * h
        pw, ph = (x2 - x1) * 0.12, (y2 - y1) * 0.12
        x1, y1 = int(max(0, x1 - pw)), int(max(0, y1 - ph))
        x2, y2 = int(min(w, x2 + pw)), int(min(h, y2 + ph))
        if x2 - x1 < 6 or y2 - y1 < 6:
            return None
        crop = bgr[y1:y2, x1:x2]
        s = max(crop.shape[:2])
        sq = np.full((s, s, 3), (104, 116, 122), np.uint8)   # CLIP mean colour (BGR) as padding
        oy, ox = (s - crop.shape[0]) // 2, (s - crop.shape[1]) // 2
        sq[oy:oy + crop.shape[0], ox:ox + crop.shape[1]] = crop
        rgb = cv2.cvtColor(cv2.resize(sq, (224, 224), interpolation=cv2.INTER_CUBIC), cv2.COLOR_BGR2RGB)
        x = (rgb.astype(np.float32) / 255.0 - MEAN) / STD
        return x.transpose(2, 0, 1)[None]

    def _embed(self, bgr: np.ndarray, b) -> np.ndarray | None:
        self.load()
        if self._net is None or self._text is None:
            return None
        h, w = bgr.shape[:2]
        if min((b.x2 - b.x1) * w, (b.y2 - b.y1) * h) < MIN_SIDE_PX:
            return None   # too small for a reliable second opinion
        blob = self._blob(bgr, b)
        if blob is None:
            return None
        with self._lock:
            self._net.setInput(blob)
            emb = self._net.forward().reshape(-1).astype(np.float32)
        return emb / (np.linalg.norm(emb) + 1e-8)

    def _softmax(self, emb: np.ndarray, labels: list[str]) -> dict[str, float]:
        """Softmax over every phrasing of the given labels, summed per label."""
        wanted = set(labels)
        idx = [i for i, l in enumerate(self._prompt_labels) if l in wanted]
        logits = self._scale * (self._text[idx] @ emb)
        p = np.exp(logits - logits.max())
        p /= p.sum()
        out: dict[str, float] = {}
        for i, v in zip(idx, p):
            lab = self._prompt_labels[i]
            out[lab] = out.get(lab, 0.0) + float(v)
        return out

    def probabilities(self, bgr: np.ndarray, b) -> dict[str, float] | None:
        emb = self._embed(bgr, b)
        return None if emb is None else self._softmax(emb, self._labels)

    def choose(self, bgr: np.ndarray, b, labels: list[str]) -> tuple[str, float] | None:
        """Head-to-head: which of these labels fits the crop best (restricted softmax)."""
        emb = self._embed(bgr, b)
        if emb is None:
            return None
        p = self._softmax(emb, labels)
        top = max(p, key=p.get)
        return top, p[top]

    def refine(self, bgr: np.ndarray, boxes: list) -> list:
        """Second opinion on each belonging. Conservative: only clear, head-to-head-confirmed relabels."""
        if not boxes or not self.available:
            return boxes
        out = []
        checked = 0
        vocab = [l for l in self._labels if l == OTHER or l in BELONGINGS]
        for b in sorted(boxes, key=lambda x: -x.confidence):
            if b.category not in BELONGINGS or checked >= MAX_CROPS:
                out.append(b)
                continue
            emb = self._embed(bgr, b)
            if emb is None:
                # too small to double-check: keep it only if the detector itself is fairly sure
                if b.source == "coco" or b.confidence >= SMALL_UNVERIFIED_MIN_CONF:
                    out.append(b)
                continue
            checked += 1
            p = self._softmax(emb, vocab)
            pd, po = p.get(b.category, 0.0), p.get(OTHER, 0.0)
            top = max((k for k in p if k != OTHER), key=p.get)
            pt = p[top]
            # a confident COCO-trained box is more reliable than zero-shot CLIP: only re-check uncertain ones
            # The COCO model cannot name things outside its 80 classes (charger → "book", watch → "remote"),
            # so CLIP may correct it towards those; between two classes COCO knows, a confident COCO box wins.
            outside_coco = top not in COCO_OWNED and b.category in COCO_STAND_INS
            may_relabel = b.source != "coco" or b.confidence < RELABEL_MAX_COCO_CONF or outside_coco
            need_h2h = HEAD_TO_HEAD_P if (b.source != "coco" or b.confidence < RELABEL_MAX_COCO_CONF) else HEAD_TO_HEAD_STRONG
            if may_relabel and top != b.category and pt >= RELABEL_P and pt >= RELABEL_RATIO * max(pd, 1e-6):
                h2h = self._softmax(emb, [b.category, top])
                if h2h.get(top, 0) >= need_h2h:
                    conf = float(min(0.95, 0.5 * b.confidence + 0.5 * h2h[top]))
                    out.append(replace(b, category=top, confidence=conf, note=f"relabelled {b.category}→{top} by verifier"))
                    continue
            if po >= DROP_OTHER_P and pd < DISAGREE_P and b.confidence < DROP_MAX_CONF:
                continue   # almost certainly a person / hand / background
            if pd < DISAGREE_P:
                out.append(replace(b, confidence=float(b.confidence * 0.85), note=f"verifier unsure (thinks {top})"))
            else:
                conf = float(min(0.97, b.confidence + 0.15 * pd * (1 - b.confidence)))
                out.append(replace(b, confidence=conf, note="verified"))
        out.sort(key=lambda x: -x.confidence)
        return out


verifier = Verifier()
