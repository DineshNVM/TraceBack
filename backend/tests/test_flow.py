"""
End-to-end API test of the real (non-demo) workflow against a throwaway data directory.

Run:  .venv/Scripts/python -m pytest tests -q      (or: python tests/test_flow.py)
Uses the real detector in models/ (YOLO-World or COCO fallback) via OpenCV DNN.
Test images are synthetic (drawn with OpenCV) so the test needs no external files.
"""
from __future__ import annotations

import os
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
_tmp = tempfile.mkdtemp(prefix="rr-test-")
os.environ["RR_DATA_DIR"] = _tmp
os.environ.setdefault("RR_MODELS_DIR", str(ROOT.parent / "models"))

import cv2  # noqa: E402
import numpy as np  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402


def jpeg(img) -> bytes:
    return cv2.imencode(".jpg", img)[1].tobytes()


def scene(seed: int, shift: int = 0) -> np.ndarray:
    rng = np.random.default_rng(seed)
    img = np.full((720, 1280, 3), 60, np.uint8)
    cv2.rectangle(img, (0, 450), (1280, 720), (40, 60, 90), -1)
    for _ in range(40):
        x, y = rng.integers(0, 1200), rng.integers(0, 650)
        cv2.rectangle(img, (int(x), int(y)), (int(x) + 60, int(y) + 50), tuple(int(c) for c in rng.integers(0, 255, 3)), -1)
    cv2.circle(img, (300 + shift, 520), 60, (20, 20, 200), -1)
    return img


def run() -> None:
    with TestClient(app) as c:
        meta = c.get("/api/meta").json()
        print("detector:", meta["detector"]["model"], meta["detector"]["available"])
        assert meta["detector"]["available"]

        r = c.post("/api/auth/register", json={"email": "t@example.com", "password": "correct-horse", "name": "Tess"})
        assert r.status_code == 200, r.text
        H = {"Authorization": f"Bearer {r.json()['token']}"}
        assert c.post("/api/auth/register", json={"email": "t@example.com", "password": "correct-horse"}).status_code == 409
        assert c.post("/api/auth/login", json={"email": "t@example.com", "password": "nope"}).status_code == 401
        assert c.get("/api/rooms").status_code == 401

        room = c.post("/api/rooms", json={"name": "Bedroom", "kind": "bedroom"}, headers=H).json()
        rid = room["id"]
        # monitoring requires consent
        assert c.post(f"/api/rooms/{rid}/monitoring/start", json={"interval_s": 15}, headers=H).status_code == 412
        c.post("/api/settings/camera-consent", headers=H)
        cam = c.post(f"/api/rooms/{rid}/cameras", json={"label": "Test cam", "device_key": "abc"}, headers=H).json()
        sess = c.post(f"/api/rooms/{rid}/monitoring/start", json={"interval_s": 15, "camera_id": cam["id"]}, headers=H).json()
        assert sess["status"] == "active"

        # corrupt image -> 422
        bad = c.post(f"/api/rooms/{rid}/captures", files={"file": ("x.jpg", b"\xff\xd8\xffgarbage", "image/jpeg")},
                     data={"source": "camera", "session_id": str(sess["id"])}, headers=H)
        assert bad.status_code == 422, bad.text

        img1 = scene(1)
        r1 = c.post(f"/api/rooms/{rid}/captures", files={"file": ("f.jpg", jpeg(img1), "image/jpeg")},
                    data={"source": "camera", "session_id": str(sess["id"])}, headers=H).json()
        assert r1["skipped"] is False and r1["capture_id"], r1
        print("capture 1:", r1["inference_ms"], "ms,", len(r1["detections"]), "detections")

        # identical frame -> skipped, not stored
        r2 = c.post(f"/api/rooms/{rid}/captures", files={"file": ("f.jpg", jpeg(img1), "image/jpeg")},
                    data={"source": "camera", "session_id": str(sess["id"])}, headers=H).json()
        assert r2["skipped"] and r2["reason"] == "unchanged", r2
        # changed frame -> stored
        r3 = c.post(f"/api/rooms/{rid}/captures", files={"file": ("f.jpg", jpeg(scene(1, shift=300)), "image/jpeg")},
                    data={"source": "camera", "session_id": str(sess["id"])}, headers=H).json()
        assert r3["skipped"] is False, r3

        # real photo upload with the bundled sample (if present) exercises real boxes
        caps = c.get(f"/api/rooms/{rid}/captures", headers=H).json()
        assert len(caps) == 2
        cap = c.get(f"/api/captures/{caps[0]['id']}", headers=H).json()
        assert cap["room_name"] == "Bedroom"
        img = c.get(f"/api/images/{cap['id']}?t={H['Authorization'][7:]}")
        assert img.status_code == 200 and img.headers["content-type"] == "image/jpeg"
        assert c.get(f"/api/images/{cap['id']}?t=bogus").status_code == 401
        assert "no-cache" in img.headers["cache-control"]

        # re-analyse one stored photo, and all outdated ones
        n_before = len(cap["detections"])
        ra = c.post(f"/api/captures/{cap['id']}/reanalyse", headers=H)
        assert ra.status_code == 200 and ra.json()["id"] == cap["id"] and len(ra.json()["detections"]) == n_before, ra.text
        assert ra.json()["captured_at"] == cap["captured_at"]
        assert c.post("/api/captures/reanalyse", headers=H).json()["outdated"] == 0

        # pause / resume / stop; captures rejected while paused
        c.post(f"/api/monitoring/{sess['id']}/pause", headers=H)
        rp = c.post(f"/api/rooms/{rid}/captures", files={"file": ("f.jpg", jpeg(scene(7)), "image/jpeg")},
                    data={"source": "camera", "session_id": str(sess["id"])}, headers=H)
        assert rp.status_code == 409
        c.post(f"/api/monitoring/{sess['id']}/resume", headers=H)
        st = c.post(f"/api/monitoring/{sess['id']}/stop", json={"reason": "user"}, headers=H).json()
        assert st["status"] == "stopped" and st["capture_count"] == 2 and st["skipped_count"] == 1

        # revoking camera consent ends running sessions immediately; re-granting allows a new start
        s2 = c.post(f"/api/rooms/{rid}/monitoring/start", json={"interval_s": 15}, headers=H).json()
        c.post("/api/settings/camera-consent?revoke=true", headers=H)
        act = c.get("/api/monitoring/active", headers=H)
        assert act.status_code == 200 and all(x["id"] != s2["id"] for x in act.json()), act.text
        assert c.post(f"/api/rooms/{rid}/monitoring/start", json={"interval_s": 15}, headers=H).status_code == 412
        c.post("/api/settings/camera-consent", headers=H)

        # rename: blank / duplicate names rejected, valid rename works
        rid2 = c.post("/api/rooms", json={"name": "Spare Room", "kind": "custom"}, headers=H).json()["id"]
        assert c.patch(f"/api/rooms/{rid2}", json={"name": "  "}, headers=H).status_code == 422
        room_name = c.get(f"/api/rooms/{rid}", headers=H).json()["name"]
        assert c.patch(f"/api/rooms/{rid2}", json={"name": room_name.upper()}, headers=H).status_code == 409
        rn = c.patch(f"/api/rooms/{rid2}", json={"name": "Guest Room", "kind": "bedroom"}, headers=H)
        assert rn.status_code == 200 and rn.json()["name"] == "Guest Room" and rn.json()["kind"] == "bedroom"
        assert c.delete(f"/api/rooms/{rid2}", headers=H).status_code == 200
        assert c.get(f"/api/rooms/{rid2}", headers=H).status_code == 404

        # register object (reference photo) + search
        o = c.post("/api/objects", data={"name": "My Black Headphones", "category": "headphones", "description": "x"},
                   files=[("files", ("ref.jpg", jpeg(scene(3)), "image/jpeg"))], headers=H)
        assert o.status_code == 200, o.text
        obj = o.json()
        assert obj["references"] and obj["recognition"]["state"] in ("ready", "weak")
        s = c.post("/api/search", json={"query": "where are my headphones?"}, headers=H).json()
        assert s["object"]["name"] == "My Black Headphones"
        assert s["status"] in ("not_found", "seen_latest", "not_in_latest", "uncertain")
        print("search headphones ->", s["status"], "|", s["message"][:90])
        assert c.post("/api/search", json={"query": "blah blah"}, headers=H).json()["status"] == "not_understood"

        # two objects of one kind: a generic search doesn't silently pick one of them
        o2 = c.post("/api/objects", data={"name": "Old Headphones", "category": "headphones", "description": ""},
                    headers=H).json()
        g = c.post("/api/search", json={"query": "headphones"}, headers=H).json()
        assert g["object"] is None and g["category"] == "headphones", g
        assert {a["name"] for a in g["alternatives"]} == {"My Black Headphones", "Old Headphones"}
        assert c.post("/api/search", json={"query": "old headphones"}, headers=H).json()["object"]["name"] == "Old Headphones"
        # a clearly detected pair of headphones that couldn't be confirmed as *this* object is still shown
        from app.db import SessionLocal
        from app.models import CapturedImage as _C, Detection as _D
        with SessionLocal() as db:
            cp = db.get(_C, cap["id"])
            db.add(_D(image_id=cp.id, room_id=cp.room_id, category="headphones", confidence=0.8,
                      x1=.1, y1=.1, x2=.3, y2=.3, detected_at=cp.captured_at))
            db.commit()
        f = c.post("/api/search", json={"query": "where are my black headphones"}, headers=H).json()
        assert f["object"]["name"] == "My Black Headphones" and f["status"] == "uncertain", f["status"]
        assert f.get("fallback") == "category" and f["result"]["capture_id"] == cap["id"], f
        assert "couldn't confirm" in f["message"] and "Old Headphones" in f["message"], f["message"]
        g = c.post("/api/search", json={"query": "headphones"}, headers=H).json()
        assert g["status"] in ("seen_latest", "not_in_latest") and "2 registered headphoneses" not in g["ambiguity_note"], g
        c.delete(f"/api/objects/{o2['id']}", headers=H)

        # movement map (journey)
        j = c.get(f"/api/journey?object_id={obj['id']}", headers=H)
        assert j.status_code == 200 and {"stops", "moves", "rooms", "sessions", "summary"} <= set(j.json()), j.text
        assert c.get("/api/journey?category=keys", headers=H).status_code == 200
        assert c.get("/api/journey?category=where is my wallet", headers=H).json()["category"] == "wallet"
        assert c.get("/api/journey", headers=H).status_code == 422
        assert c.get("/api/journey?category=sofa", headers=H).status_code == 422
        assert c.get(f"/api/journey?object_id={obj['id']}&session_id={sess['id']}", headers=H).status_code == 200

        # isolation: another user can't see these
        r = c.post("/api/auth/register", json={"email": "u@example.com", "password": "another-pass"})
        H2 = {"Authorization": f"Bearer {r.json()['token']}"}
        assert c.get(f"/api/rooms/{rid}", headers=H2).status_code == 404
        assert c.get(f"/api/captures/{cap['id']}", headers=H2).status_code == 404
        assert c.get(f"/api/images/{cap['id']}?t={H2['Authorization'][7:]}").status_code == 404
        assert c.get("/api/objects", headers=H2).json() == []
        assert c.get(f"/api/journey?object_id={obj['id']}", headers=H2).status_code == 404

        # demo is read-only and separate
        D = {"Authorization": f"Bearer {c.post('/api/auth/demo').json()['token']}"}
        assert c.post("/api/rooms", json={"name": "X"}, headers=D).status_code == 403
        demo = c.post("/api/search", json={"query": "where are my headphones"}, headers=D).json()
        assert demo["status"] == "seen_latest" and demo["result"]["image"]["source"] == "demo"
        keys = next(o for o in c.get("/api/objects", headers=D).json() if o["category"] == "keys")
        jd = c.get(f"/api/journey?object_id={keys['id']}", headers=D).json()
        assert jd["summary"]["stops"] >= 2 and jd["summary"]["room_changes"] >= 1, jd["summary"]
        assert all(m["from"] + 1 == m["to"] for m in jd["moves"])

        # deletion
        last_id = max(x["id"] for x in c.get(f"/api/rooms/{rid}/captures", headers=H).json())
        assert c.delete(f"/api/captures/{cap['id']}", headers=H).json()["ok"]
        assert c.delete("/api/captures", headers=H).json()["deleted"] == 1
        # ids are never handed out twice (a cached photo URL must never show a different photo)
        rn = c.post(f"/api/rooms/{rid}/captures", files={"file": ("f.jpg", jpeg(scene(9)), "image/jpeg")},
                    data={"source": "upload"}, headers=H).json()
        assert rn["capture_id"] > last_id, (rn, last_id)
        act = c.get("/api/activity", headers=H).json()
        assert any(a["kind"] == "privacy" for a in act)
        print("OK: all checks passed")


def test_flow():
    run()


if __name__ == "__main__":
    run()
