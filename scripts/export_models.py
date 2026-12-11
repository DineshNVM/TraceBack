"""
One-time model preparation for TraceBack.

TraceBack's backend runs inference with OpenCV's DNN module on ONNX files so the
runtime needs only `opencv-python-headless` + `numpy` (no PyTorch). This script is
run ONCE, in a separate Python 3.10-3.12 environment that has PyTorch, to produce:

  models/detector.onnx      YOLO-World v2 (open-vocabulary YOLO) with TraceBack's
                            household vocabulary baked in. COCO-only YOLO models
                            cannot detect headphones, wallets, keys, glasses, watches
                            or chargers, which are exactly what people lose.
  models/detector.json      the class list, in output order
  models/embedder.onnx      MobileNetV3-Large (ImageNet) feature extractor used to
                            build visual embeddings for personal-belonging matching
  models/detector_coco.onnx optional fallback: plain YOLO11s (80 COCO classes)

Usage (from the repo root):
    pip install torch torchvision ultralytics onnx onnxslim   # in a py3.12 env
    python scripts/export_models.py
"""
from __future__ import annotations

import json
import os
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MODELS = ROOT / "models"
MODELS.mkdir(exist_ok=True)

# Household vocabulary. Order matters: it defines class ids in the ONNX output.
# Prompts are phrased the way CLIP-style text encoders understand best.
VOCAB = [
    ("headphones", "headphones"), ("headphones", "headset"),
    ("earphones", "earbuds"), ("earphones", "wireless earbuds"), ("earphones", "airpods case"),
    ("earphones", "earbuds charging case"),
    ("phone", "cell phone"), ("phone", "smartphone"),
    ("wallet", "wallet"), ("wallet", "leather wallet"),
    ("keys", "keys"), ("keys", "car key"), ("keys", "keychain"),
    ("bag", "bag"), ("backpack", "backpack"),
    ("bottle", "water bottle"), ("cup", "mug"),
    ("book", "book"), ("remote", "remote control"), ("laptop", "laptop"),
    ("keyboard", "computer keyboard"), ("mouse", "computer mouse"), ("shoe", "shoe"),
    ("watch", "wristwatch"), ("watch", "watch"), ("watch", "metal watch with bracelet"),
    ("glasses", "glasses"), ("glasses", "sunglasses"),
    ("charger", "phone charger"), ("charger", "wall charger"), ("charger", "power adapter"),
    ("charger", "usb charger plug"),
    ("cable", "cable"), ("cable", "charging cable"),
    ("toy", "toy"), ("teddy bear", "teddy bear"),
    ("pen", "pen"), ("pen", "pencil"), ("pen", "marker pen"),
    ("notebook", "notebook"), ("tablet", "tablet computer"), ("camera", "camera"),
    ("game controller", "game controller"), ("cap", "cap"), ("umbrella", "umbrella"), ("scissors", "scissors"),
    ("plant", "potted plant"), ("lamp", "lamp"), ("chair", "chair"), ("bed", "bed"), ("pillow", "pillow"),
    ("sofa", "couch"), ("table", "table"), ("monitor", "computer monitor"), ("clock", "clock"),
]


def export_detector() -> None:
    from ultralytics import YOLO

    labels = [v[0] for v in VOCAB]
    prompts = [v[1] for v in VOCAB]
    weights = os.environ.get("RR_WORLD_WEIGHTS", "yolov8m-worldv2.pt")   # m: clearly more accurate than s on CPU
    model = YOLO(weights)
    model.set_classes(prompts)
    out = model.export(format="onnx", imgsz=640, opset=12, simplify=True, dynamic=False)
    shutil.move(out, MODELS / "detector.onnx")
    (MODELS / "detector.json").write_text(
        json.dumps({"model": Path(weights).stem, "imgsz": 640, "labels": labels, "prompts": prompts}, indent=2)
    )
    print("detector ->", MODELS / "detector.onnx")


def export_coco_fallback() -> None:
    from ultralytics import YOLO

    model = YOLO("yolo11s.pt")
    out = model.export(format="onnx", imgsz=640, opset=12, simplify=True, dynamic=False)
    shutil.move(out, MODELS / "detector_coco.onnx")
    (MODELS / "detector_coco.json").write_text(
        json.dumps({"model": "yolo11s", "imgsz": 640, "labels": list(model.names.values())}, indent=2)
    )
    print("coco fallback ->", MODELS / "detector_coco.onnx")


def export_embedder() -> None:
    import torch
    import torchvision

    weights = torchvision.models.MobileNet_V3_Large_Weights.IMAGENET1K_V2
    net = torchvision.models.mobilenet_v3_large(weights=weights).eval()

    class Embed(torch.nn.Module):
        def __init__(self, m):
            super().__init__()
            self.features = m.features
            self.pool = torch.nn.AdaptiveAvgPool2d(1)

        def forward(self, x):
            f = self.pool(self.features(x)).flatten(1)
            return torch.nn.functional.normalize(f, dim=1)

    dummy = torch.randn(1, 3, 224, 224)
    torch.onnx.export(Embed(net), dummy, str(MODELS / "embedder.onnx"), opset_version=12,
                      input_names=["input"], output_names=["embedding"], dynamo=False)
    print("embedder ->", MODELS / "embedder.onnx")


# CLIP label verifier: zero-shot second opinion on every detected box.
# Several phrasings per label; embeddings are averaged (prompt ensembling).
VERIFY_PROMPTS = {
    "headphones": ["over-ear headphones", "a pair of headphones", "a headset"],
    "earphones": ["wireless earbuds", "earphones", "an airpods charging case", "a small rounded earbuds case",
                  "a closed wireless earbuds case", "an earbuds case lying on a table"],
    "phone": ["a smartphone", "a mobile phone", "a cell phone", "an iphone", "a smartphone lying face down on a table",
              "the back of a smartphone in a black case", "a black smartphone with a dark screen", "a phone screen"],
    "wallet": ["a leather wallet", "a folded bifold wallet", "a wallet with cards"],
    "keys": ["a bunch of keys", "a set of keys on a keyring", "a car key"],
    "bag": ["a handbag", "a bag", "a tote bag"],
    "backpack": ["a backpack", "a school backpack"],
    "bottle": ["a bottle", "a water bottle", "a plastic bottle"],
    "cup": ["a cup", "a coffee mug", "a drinking glass"],
    "book": ["a book", "a stack of books", "a hardcover book"],
    "remote": ["a tv remote control", "a remote control"],
    "laptop": ["a laptop computer", "an open laptop", "a closed laptop"],
    "keyboard": ["a computer keyboard", "a keyboard"],
    "mouse": ["a computer mouse", "a wireless computer mouse"],
    "shoe": ["a shoe", "a sneaker", "a pair of shoes"],
    "watch": ["a wristwatch", "a smartwatch", "a metal watch with a bracelet", "a watch lying on a table"],
    "glasses": ["a pair of glasses", "eyeglasses", "sunglasses"],
    "charger": ["a phone charger", "a white wall charger plug", "a usb power adapter", "a charging brick with plug pins",
                "a laptop charger"],
    "cable": ["a cable", "a charging cable", "a usb cable"],
    "toy": ["a toy", "a children's toy"],
    "teddy bear": ["a teddy bear", "a stuffed animal"],
    "pen": ["a pen", "a ballpoint pen", "a pencil", "a marker pen"],
    "notebook": ["a notebook", "a paper notebook", "a notepad"],
    "tablet": ["a tablet computer", "an ipad"],
    "camera": ["a camera", "a digital camera"],
    "game controller": ["a game controller", "a gamepad"],
    "cap": ["a baseball cap", "a hat"],
    "umbrella": ["an umbrella"],
    "scissors": ["a pair of scissors", "scissors"],
    "plant": ["a potted plant", "a houseplant"],
    "lamp": ["a lamp", "a desk lamp"],
    "chair": ["a chair", "an office chair"],
    "bed": ["a bed"],
    "pillow": ["a pillow", "a cushion"],
    "sofa": ["a sofa", "a couch"],
    "table": ["a table", "a desk"],
    "monitor": ["a computer monitor", "a television", "a screen"],
    "clock": ["a clock", "a wall clock", "an alarm clock"],
    "__other__": ["a person", "a human hand", "a face", "a wall", "a floor", "a window", "a curtain",
                   "a blurry background", "a shelf", "a door", "a piece of paper", "a box", "clothes", "an animal"],
}


def export_verifier() -> None:
    import clip
    import numpy as np
    import torch

    root = os.environ.get("RR_CLIP_DIR")
    model, _ = clip.load("ViT-B/32", device="cpu", jit=False, download_root=root)
    model = model.float().eval()

    class Visual(torch.nn.Module):
        def __init__(self, v):
            super().__init__()
            self.v = v

        def forward(self, x):
            return torch.nn.functional.normalize(self.v(x), dim=1)

    torch.onnx.export(Visual(model.visual), torch.randn(1, 3, 224, 224), str(MODELS / "verifier.onnx"),
                      opset_version=14, input_names=["input"], output_names=["embedding"], dynamo=False)
    # one embedding per phrasing; at runtime probabilities are summed per label, so an object
    # matches if ANY phrasing fits (a phone seen from the front OR lying face down)
    labels, prompt_labels, embs = list(VERIFY_PROMPTS), [], []
    with torch.no_grad():
        for label, prompts in VERIFY_PROMPTS.items():
            texts = [f"a photo of {p}." for p in prompts]
            t = torch.nn.functional.normalize(model.encode_text(clip.tokenize(texts)).float(), dim=1)
            embs.extend(t.numpy())
            prompt_labels.extend([label] * len(prompts))
    np.save(MODELS / "verifier_text.npy", np.stack(embs).astype("float32"))
    (MODELS / "verifier.json").write_text(json.dumps({"model": "clip-vit-b32", "labels": labels,
                                                      "prompt_labels": prompt_labels,
                                                      "logit_scale": float(model.logit_scale.exp())}, indent=2))
    print("verifier ->", MODELS / "verifier.onnx")


if __name__ == "__main__":
    which = set(sys.argv[1:]) or {"detector", "embedder", "coco", "verifier"}
    if "detector" in which:
        export_detector()
    if "embedder" in which:
        export_embedder()
    if "coco" in which:
        export_coco_fallback()
    if "verifier" in which:
        export_verifier()
