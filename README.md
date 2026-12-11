# TraceBack

**Your room. Your memory.** TraceBack watches your rooms through a camera you
explicitly enable. It detects everyday belongings in each capture and remembers
where it last saw them. Ask *"Where are my headphones?"* and it shows the **actual
photo** it took, with the object highlighted. You also get the room, the
approximate position, the time it was seen and how confident it is.

All processing runs locally: images and inference never leave your machine.

---

## Quick start

Prerequisites: Python 3.11+ (developed on 3.15), Node 20+.

```powershell
# 1. Backend
python -m venv backend/.venv
backend/.venv/Scripts/pip install -r backend/requirements.txt
backend/.venv/Scripts/python -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8765
```

```powershell
# 2. Frontend (second terminal)
npm --prefix frontend install
npm --prefix frontend run dev
```

Open <http://localhost:5199>. Choose **Create account** for real monitoring, or
**Explore the demo** for a read-only sample home.

- The Vite dev server proxies `/api` to port 8765. Set `RR_API_PORT` to use another port.
- The data directory defaults to `data/`; override it with `RR_DATA_DIR`.
- Set `RR_SECRET_KEY` in production. Otherwise a key is generated into `data/.secret_key`.

Tests (end-to-end API flow against a temporary data directory):

```powershell
backend/.venv/Scripts/python backend/tests/test_flow.py
```

---

## Share it publicly (free, from your own PC)

`scripts/start_public.ps1` serves the built website and the API from one server and opens a free
**Cloudflare quick tunnel**, which gives a public `https://….trycloudflare.com` link (https is required for
the camera to work on other devices):

```powershell
winget install Cloudflare.cloudflared          # once
powershell -ExecutionPolicy Bypass -File scripts\start_public.ps1
```

The script downloads the models and builds the website if needed. The link works while the script runs
(press Ctrl+C to stop) and **changes every time it starts**. Photos stay on your PC. Anyone with the link
can create an account on your server, so share it only with people you trust.

## Models

Inference runs on **ONNX files through OpenCV's DNN module**, so the server
needs no PyTorch. The files live in `models/`. They are not stored in git (two of them are over GitHub's 100 MB
limit); they are published as assets of the GitHub Release **`models-v1`**. Download them with:

```bash
python scripts/fetch_models.py      # standard library only; skips files already present
```

Run this once after cloning, and as a build step when deploying.


| File | Purpose |
|---|---|
| `detector_coco.onnx` + `.json` | YOLO11s (COCO). Accurate on common objects: phone, laptop, remote, scissors, cup, book … |
| `detector.onnx` + `.json` | YOLO-World v2 **m** (open vocabulary). Adds what COCO cannot see: headphones, wallet, keys, glasses, watch, charger, pen … |
| `verifier.onnx` + `verifier.json` + `verifier_text.npy` | CLIP ViT-B/32 image encoder + text embeddings of every label: the label checker. |
| `embedder.onnx` | MobileNetV3-Large feature extractor (960-d, L2-normalised) for recognising *your specific* belongings. |

### Detection accuracy

Every frame runs through an **ensemble** (`backend/app/vision/detector.py`):

1. **YOLO11 (COCO)** is authoritative for the classes it was trained on.
2. **YOLO-World** contributes only the classes COCO does not have. When both models label the same box
   differently (a pen that COCO calls "scissors", because COCO has no "pen"), CLIP decides between the two labels.
3. **CLIP verifier** gives a second opinion on each belonging larger than 48 px. It relabels only when it
   is clearly sure *and* wins a head-to-head comparison, and never overrides a confident (≥ 60 %) COCO box.
   Disagreement lowers confidence instead, so the result shows as *uncertain*.

Each part is optional: whatever is in `models/` is used. Measured on the labelled
[coco128](https://github.com/ultralytics/assets) sample:

- The ensemble keeps COCO-level precision and recall.
- YOLO-World alone finds only ~32 % of these objects.
- The CLIP check harms ≈ 2 % of correct labels.

Very small objects (a phone covering ~2 % of the frame) and thin objects held in a hand are still often missed.
Place the camera so the places where things get left are reasonably large in the frame.
CPU time is ≈ 0.4–0.6 s per frame.

To regenerate them, run `scripts/export_models.py` once, in a separate Python
3.10–3.12 environment that has `torch`, `ultralytics`, `onnx` and (for YOLO-World)
`openai-clip`:

```powershell
python scripts/export_models.py                 # all
python scripts/export_models.py coco            # only the COCO model
python scripts/export_models.py verifier        # CLIP verifier (set RR_CLIP_DIR to a folder with ViT-B-32.pt)
# RR_WORLD_WEIGHTS=yolov8s-worldv2.pt to export the smaller/faster open-vocabulary model
```

Settings → *System* shows which detector is active.

---

### Re-analysing older photos
When the detector improves, photos taken earlier keep their old labels until they are analysed again.
Open a photo and press **Re-analyse**, or use **Settings → System → Re-analyse older photos** to update every
photo that an earlier model version analysed. The original capture time is kept.

## How it works

```
browser camera ──(frame, only while monitoring is on)──▶ POST /api/rooms/{id}/captures
                                                          │
             unchanged-scene check (Lab colour signature) ┤ unchanged → extend "confirmed until", don't store
                                                          ▼
                                 YOLO detector (ONNX) → boxes, categories, confidence
                                                          ▼
         per-belonging features: MobileNet embedding + HSV colour histogram + ORB keypoints
                                                          ▼
     recogniser: score vs registered objects' reference photos → match / possible / category
                                                          ▼
          spatial description ("on the left side of the desk"), Sighting rows, activity log
```

- **Registering an object.** The detector isolates the item in each reference
  photo and stores its features. Earlier history is then re-scanned
  (backfilled), so the object can be found in photos taken before it was
  registered.
- **Movement map.** For any object, `GET /api/journey` groups its sightings into *stops* (same room,
  roughly the same spot) and *moves*. The UI draws the route on the room's real photo, with numbered pins,
  arrows, a cross-room route strip and "Play route". It is available in Find results and in My Objects →
  Movement map, and can be filtered to a single recording (monitoring session).
- **Search.** Synonyms and fuzzy matching map the question to categories or
  registered objects. The engine then answers with one of these states:
  - `seen_latest`: the object is in the room's newest capture.
  - `not_in_latest`: it was last seen earlier, and the newest capture no longer shows it.
  - `uncertain`: only low-confidence candidates were found.
  - `not_found`
  - `not_understood`

  The wording is always "last seen …". TraceBack never claims to know where
  something *is now*.
- **Honesty rules.** Real accounts only ever show real captures. Low-confidence
  matches are labelled as such, and newer uncertain sightings are surfaced
  alongside the reliable one.

### Code layout

```
backend/app/
  main.py            app, lifespan (DB, model warm-up, demo seed, retention loop)
  config.py db.py models.py security.py storage.py
  routers/           auth, rooms (cameras, monitoring, captures), objects, misc (search, activity, settings, images, dashboard)
  services/          search engine, activity log, retention
  vision/            detector, features, recognizer, spatial, pipeline, taxonomy, imageio
  demo/              SVG scene generator + demo seeding
frontend/src/
  pages/             Landing, Start, Dashboard, Find, Rooms, RoomDetail, Objects, Activity, Settings
  components/        AppShell, MemoryViewer (zoom/pan/highlight), AskBar, Crop, ui kit
  lib/               api client, auth, monitor engine (getUserMedia capture loop), types
scripts/export_models.py
```

Storage is abstracted behind `Storage` (`storage.py`, local disk today).
SQLAlchemy models use portable types and UTC timestamps, so moving to PostgreSQL
means changing `DATABASE_URL`.

---

## Privacy

- **Turning the camera off** works from the nav chip (**Off**), from the button on the live video, from
  *Stop & turn camera off* on the room page, or by revoking consent. It stops the hardware track immediately,
  even while the camera is still starting or the server is unreachable.
- The camera only turns on after you give **explicit per-account consent**, and
  only while a monitoring session is running. A live indicator stays visible in
  the nav for the whole session. Consent can be revoked in Settings, which stops
  monitoring.
- Frames are processed on your server. Nothing is sent to third parties, and
  EXIF metadata is stripped from stored images.
- **Retention:**
  - Captures older than your retention period are purged hourly.
  - You can delete individual captures, a room's history, your search history, or
    your entire account.
- **Isolation:** every query is scoped to the signed-in user. Image URLs require
  a valid token, and tokens issued before an account was recreated are rejected.

## Demo mode

**Explore the demo** signs into a separate, read-only demo user. Its rooms are
**illustrations** generated from SVG with exact annotations. Every image is
stamped "DEMO ILLUSTRATION" and labelled *Demo data* throughout the UI, and the
data is never mixed with real accounts. Search, timelines and position changes
run on the real engine.

## Known limitations

- Monitoring runs in the browser, so captures happen only while a TraceBack tab
  is open. RTSP and IP-camera ingestion are planned (the Camera model already
  has a `kind`).
- With only the COCO model, categories outside COCO (headphones, wallet, keys, glasses, watch,
  charger, pen) cannot be detected. Export `detector.onnx` (YOLO-World) to enable them.
- Open-vocabulary detection of small, unusual items is still imperfect: expect some misses and the
  occasional wrong label, shown as *uncertain* when the models disagree.
- Positions are approximate descriptions relative to detected furniture, not
  3-D localisation.
- Recognition of a specific item improves with 2–4 clear reference photos from
  different angles. Visually identical items cannot be told apart.
