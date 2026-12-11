"""Download TraceBack's model files from the GitHub Release (for deployment and fresh clones).

    python scripts/fetch_models.py                  # default release: models-v1
    python scripts/fetch_models.py --tag models-v2  # another release

The models are too large to live in git (GitHub's limit is 100 MB per file), so they are published
as assets of a GitHub Release. Uses only the Python standard library. Files that are already present
with the right size are skipped, so the script is safe to run on every deploy.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import urllib.request
from pathlib import Path

REPO = os.getenv("TB_MODELS_REPO", "DineshNVM/TraceBack")
MODELS = Path(__file__).resolve().parent.parent / "models"
FILES = [
    "detector.onnx", "detector.json",
    "detector_coco.onnx", "detector_coco.json",
    "embedder.onnx",
    "verifier.onnx", "verifier.json", "verifier_text.npy",
]


def _get(url: str):
    req = urllib.request.Request(url, headers={"User-Agent": "traceback-fetch-models",
                                               "Accept": "application/vnd.github+json"})
    return urllib.request.urlopen(req, timeout=60)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--tag", default=os.getenv("TB_MODELS_TAG", "models-v1"))
    args = ap.parse_args()

    try:
        with _get(f"https://api.github.com/repos/{REPO}/releases/tags/{args.tag}") as r:
            assets = {a["name"]: a for a in json.load(r)["assets"]}
    except Exception as e:  # noqa: BLE001
        print(f"Could not read release '{args.tag}' of {REPO}: {e}", file=sys.stderr)
        return 1

    missing = [f for f in FILES if f not in assets]
    if missing:
        print(f"Release '{args.tag}' is missing: {', '.join(missing)}", file=sys.stderr)
        return 1

    MODELS.mkdir(exist_ok=True)
    for name in FILES:
        a, dest = assets[name], MODELS / name
        if dest.exists() and dest.stat().st_size == a["size"]:
            print(f"ok       {name}")
            continue
        tmp = dest.with_suffix(dest.suffix + ".part")
        print(f"download {name} ({a['size'] / 1e6:.1f} MB)", flush=True)
        with _get(a["browser_download_url"]) as r, open(tmp, "wb") as f:
            while chunk := r.read(1 << 20):
                f.write(chunk)
        if tmp.stat().st_size != a["size"]:
            tmp.unlink()
            print(f"{name}: incomplete download, try again", file=sys.stderr)
            return 1
        tmp.replace(dest)
    print(f"All models are in {MODELS}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
