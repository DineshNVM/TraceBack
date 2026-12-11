"""TraceBack API."""
from __future__ import annotations

import asyncio
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy.exc import OperationalError

from .config import CORS_ORIGINS
from .db import Base, SessionLocal, engine
from .routers import auth, misc, objects, rooms
from .services.retention import retention_loop
from .vision.detector import detector
from .vision.features import embedder

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")


@asynccontextmanager
async def lifespan(app: FastAPI):
    Base.metadata.create_all(engine)
    from .models import sync_id_counters
    with engine.begin() as conn:
        sync_id_counters(conn)
    from .demo.seed import ensure_demo
    with SessionLocal() as db:
        ensure_demo(db)
    # load models once, off the event loop, so the first request isn't slow
    await asyncio.to_thread(detector.load)
    await asyncio.to_thread(lambda: embedder.available)
    task = asyncio.create_task(retention_loop())
    yield
    task.cancel()


app = FastAPI(title="TraceBack API", version="1.0.0", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=CORS_ORIGINS, allow_credentials=False,
                   allow_methods=["*"], allow_headers=["*"])


@app.exception_handler(OperationalError)
async def db_down(_: Request, exc: OperationalError):
    logging.getLogger("roomrecall").error("database error: %s", exc)
    return JSONResponse(status_code=503, content={"detail": "The database is unavailable. Please try again shortly."})


@app.middleware("http")
async def security_headers(request: Request, call_next):
    resp = await call_next(request)
    resp.headers.setdefault("X-Content-Type-Options", "nosniff")
    resp.headers.setdefault("Referrer-Policy", "no-referrer")
    resp.headers.setdefault("X-Frame-Options", "DENY")
    return resp


@app.get("/api/health")
def health():
    return {"ok": True, "detector": detector.status()["available"]}


for r in (auth.router, rooms.router, objects.router, misc.router):
    app.include_router(r)


# ---- production: serve the built website (frontend/dist) from this same server --------------------
# `npm run build` in frontend/ creates dist/. In development the Vite dev server is used instead.
from pathlib import Path  # noqa: E402

from fastapi.responses import FileResponse  # noqa: E402

_DIST = Path(__file__).resolve().parents[2] / "frontend" / "dist"
if (_DIST / "index.html").is_file():
    @app.get("/{path:path}", include_in_schema=False)
    def _website(path: str):
        if path.startswith("api/"):
            return JSONResponse(status_code=404, content={"detail": "Not Found"})
        f = (_DIST / path).resolve()
        if path and f.is_file() and _DIST in f.parents:
            # hashed build assets never change; index.html must always be fresh
            cache = "public, max-age=31536000, immutable" if path.startswith("assets/") else "no-cache"
            return FileResponse(f, headers={"Cache-Control": cache})
        return FileResponse(_DIST / "index.html", headers={"Cache-Control": "no-cache"})   # app routes
