"""My Objects: personal belongings with reference photographs."""
from __future__ import annotations

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from ..config import MAX_UPLOAD_BYTES
from ..db import get_db
from ..models import ReferenceImage, RegisteredObject, Room, User
from ..security import current_user, real_user
from ..services import search as search_svc
from ..services.activity import log_event
from ..storage import storage
from ..vision import features as F
from ..vision import imageio, recognizer
from ..vision.detector import detector
from ..vision.taxonomy import BELONGINGS, related_categories
from .common import iso, own_object

router = APIRouter(prefix="/api", tags=["objects"])
MAX_REFS = 8


class ObjectPatch(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    category: str | None = None
    description: str | None = Field(default=None, max_length=1000)
    aliases: list[str] | None = None


def ref_out(r: ReferenceImage) -> dict:
    return {"id": r.id, "crop": [r.crop_x1, r.crop_y1, r.crop_x2, r.crop_y2], "crop_source": r.crop_source,
            "quality": r.quality, "created_at": iso(r.created_at)}


def object_out(db: Session, user: User, o: RegisteredObject, with_last_seen: bool = True) -> dict:
    refs = [ref_out(r) for r in o.references]
    usable = [r for r in o.references if r.features]
    if refs and all(r.storage_key.startswith("demo/") for r in o.references):
        recog = {"state": "ready", "text": "Demo reference (sample annotations)"}
    elif not refs:
        recog = {"state": "category_only", "text": "No reference photo — can only be found by category"}
    elif all(r.quality == "weak" for r in o.references):
        recog = {"state": "weak", "text": "Reference photos are weak: object not clearly isolated"}
    else:
        recog = {"state": "ready", "text": f"Visual recognition ready ({len(usable)} reference"
                                           f"{'s' if len(usable) != 1 else ''})"}
    out = {"id": o.id, "name": o.name, "category": o.category, "description": o.description,
           "aliases": o.aliases or [], "created_at": iso(o.created_at), "references": refs, "recognition": recog}
    if with_last_seen:
        res = search_svc.search(db, user, o.name, object_id=o.id, record=False)
        r = res.get("result")
        out["last_seen"] = ({"status": res["status"], "room_name": r["room_name"], "seen_at": r["seen_at"],
                             "position": r["position"], "capture_id": r["capture_id"], "box": r["box"],
                             "verdict": r["verdict"], "score": r["recognition_score"],
                             "w": r["image"]["width"], "h": r["image"]["height"]}
                            if r else {"status": res["status"]})
        out["sighting_count"] = len(res.get("history", []))
    return out


async def _add_references(db: Session, o: RegisteredObject, files: list[UploadFile]) -> list[str]:
    warnings: list[str] = []
    for f in files:
        data = await f.read(MAX_UPLOAD_BYTES + 1)
        if not data:
            continue
        if len(data) > MAX_UPLOAD_BYTES:
            raise HTTPException(413, f"{f.filename}: image too large (max 12 MB)")
        try:
            img = await run_in_threadpool(imageio.decode, data, 1280)
        except imageio.BadImage as e:
            raise HTTPException(422, f"{f.filename}: {e}")
        # isolate the object in the reference photo with the detector (largest box of a related category)
        crop_box, src, quality = (0.0, 0.0, 1.0, 1.0), "full", "ok"
        if detector.available:
            boxes, _ = await run_in_threadpool(detector.detect, img, 0.15)
            cats = related_categories(o.category)
            cands = [b for b in boxes if b.category in cats]
            if cands:
                b = max(cands, key=lambda b: b.area * (0.5 + b.confidence))
                crop_box, src = (b.x1, b.y1, b.x2, b.y2), "detector"
            else:
                quality = "weak"
                warnings.append(f"{f.filename or 'photo'}: couldn't isolate a {o.category} in this photo; "
                                "the whole image was used. A close-up on a plain background works best.")
        crop = F.crop(img, *crop_box) if src == "detector" else img
        feats = await run_in_threadpool(F.describe, crop)
        key = storage.put(imageio.encode_jpeg(img, 85), f"u{o.user_id}/objects/{o.id}", "jpg")
        db.add(ReferenceImage(object_id=o.id, storage_key=key, crop_x1=crop_box[0], crop_y1=crop_box[1],
                              crop_x2=crop_box[2], crop_y2=crop_box[3], crop_source=src,
                              features=F.pack(feats), quality=quality))
    return warnings


def _rescan(db: Session, user: User, o: RegisteredObject) -> int:
    room_ids = list(db.scalars(select(Room.id).where(Room.user_id == user.id)))
    db.flush()
    db.refresh(o)
    return recognizer.backfill(db, o, room_ids)


@router.get("/objects")
def list_objects(user: User = Depends(current_user), db: Session = Depends(get_db)):
    objs = db.scalars(select(RegisteredObject).where(RegisteredObject.user_id == user.id)
                      .options(selectinload(RegisteredObject.references))
                      .order_by(RegisteredObject.created_at.desc())).all()
    return [object_out(db, user, o) for o in objs]


@router.get("/objects/{obj_id}")
def get_object(obj_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return object_out(db, user, own_object(db, user, obj_id))


@router.get("/objects/{obj_id}/history")
def object_history(obj_id: int, room_id: int | None = None, user: User = Depends(current_user),
                   db: Session = Depends(get_db)):
    o = own_object(db, user, obj_id)
    return search_svc.search(db, user, o.name, object_id=o.id, room_id=room_id, record=False)


@router.post("/objects")
async def create_object(name: str = Form(..., min_length=1, max_length=120), category: str = Form(...),
                        description: str = Form("", max_length=1000), aliases: str = Form(""),
                        files: list[UploadFile] = File(default=[]),
                        user: User = Depends(real_user), db: Session = Depends(get_db)):
    if category not in BELONGINGS:
        raise HTTPException(422, "Choose a category from the list.")
    if len(files) > MAX_REFS:
        raise HTTPException(422, f"Up to {MAX_REFS} reference photos per object.")
    o = RegisteredObject(user_id=user.id, name=name.strip(), category=category, description=description.strip(),
                         aliases=[a.strip() for a in aliases.split(",") if a.strip()][:10])
    db.add(o)
    db.flush()
    warnings = await _add_references(db, o, files)
    found = await run_in_threadpool(_rescan, db, user, o)
    log_event(db, user.id, "object", f"Registered {o.name} ({len(files)} reference photo"
                                     f"{'s' if len(files) != 1 else ''}); {found} earlier sighting(s) found",
              object_id=o.id)
    db.commit()
    out = object_out(db, user, o)
    out["warnings"] = warnings
    out["backfilled"] = found
    return out


@router.patch("/objects/{obj_id}")
def update_object(obj_id: int, body: ObjectPatch, user: User = Depends(real_user), db: Session = Depends(get_db)):
    o = own_object(db, user, obj_id)
    rescan = False
    if body.name is not None:
        o.name = body.name.strip()
    if body.description is not None:
        o.description = body.description.strip()
    if body.aliases is not None:
        o.aliases = [a.strip() for a in body.aliases if a.strip()][:10]
    if body.category is not None and body.category != o.category:
        if body.category not in BELONGINGS:
            raise HTTPException(422, "Choose a category from the list.")
        o.category, rescan = body.category, True
    if rescan:
        _rescan(db, user, o)
    db.commit()
    return object_out(db, user, o)


@router.delete("/objects/{obj_id}")
def delete_object(obj_id: int, user: User = Depends(real_user), db: Session = Depends(get_db)):
    o = own_object(db, user, obj_id)
    keys = [r.storage_key for r in o.references]
    log_event(db, user.id, "object", f"{o.name} removed from My Objects")
    db.delete(o)
    db.commit()
    for k in keys:
        storage.delete(k)
    return {"ok": True}


@router.post("/objects/{obj_id}/references")
async def add_references(obj_id: int, files: list[UploadFile] = File(...), user: User = Depends(real_user),
                         db: Session = Depends(get_db)):
    o = own_object(db, user, obj_id)
    if len(o.references) + len(files) > MAX_REFS:
        raise HTTPException(422, f"Up to {MAX_REFS} reference photos per object.")
    warnings = await _add_references(db, o, files)
    found = await run_in_threadpool(_rescan, db, user, o)
    log_event(db, user.id, "object", f"{o.name}: reference photos updated; {found} sighting(s) after rescan",
              object_id=o.id)
    db.commit()
    out = object_out(db, user, o)
    out["warnings"] = warnings
    out["backfilled"] = found
    return out


@router.delete("/references/{ref_id}")
def delete_reference(ref_id: int, user: User = Depends(real_user), db: Session = Depends(get_db)):
    r = db.get(ReferenceImage, ref_id)
    if not r or r.obj.user_id != user.id:
        raise HTTPException(404, "Reference not found")
    o, key = r.obj, r.storage_key
    db.delete(r)
    db.flush()
    _rescan(db, user, o)
    db.commit()
    storage.delete(key)
    return object_out(db, user, o)
