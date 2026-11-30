from __future__ import annotations

import asyncio
import os
import shutil
import subprocess
import time
import uuid
from pathlib import Path
from typing import Any

from fastapi import BackgroundTasks, FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from wan_worker import WanWorker, WorkerUnavailable

DATA_DIR = Path(os.getenv("FACESTUDIO_DATA_DIR", "./facestudio-data")).resolve()
UPLOAD_DIR = DATA_DIR / "uploads"
OUTPUT_DIR = DATA_DIR / "outputs"
for directory in (UPLOAD_DIR, OUTPUT_DIR):
    directory.mkdir(parents=True, exist_ok=True)

app = FastAPI(title="FaceStudio AI inference API", version="1.0.0")
origins = [item.strip() for item in os.getenv("FACESTUDIO_CORS_ORIGINS", "*").split(",") if item.strip()]
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials="*" not in origins,
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)
worker = WanWorker()
jobs: dict[str, dict[str, Any]] = {}
queue = asyncio.Queue[str]()
worker_task: asyncio.Task[None] | None = None
MAX_UPLOAD_BYTES = int(os.getenv("FACESTUDIO_MAX_UPLOAD_BYTES", str(1_000_000_000)))
ALLOWED_VIDEO = {".mp4", ".mov", ".mkv", ".webm"}
ALLOWED_IMAGE = {".jpg", ".jpeg", ".png", ".webp"}


async def save_upload(upload: UploadFile, destination: Path, allowed: set[str]) -> None:
    suffix = Path(upload.filename or "").suffix.lower()
    if suffix not in allowed:
        raise HTTPException(status_code=415, detail=f"Unsupported file extension: {suffix or '(none)'}")
    size = 0
    try:
        with destination.open("wb") as target:
            while chunk := await upload.read(1024 * 1024):
                size += len(chunk)
                if size > MAX_UPLOAD_BYTES:
                    raise HTTPException(status_code=413, detail="Upload exceeds configured size limit")
                target.write(chunk)
    except Exception:
        destination.unlink(missing_ok=True)
        raise
    finally:
        await upload.close()
    if size == 0:
        destination.unlink(missing_ok=True)
        raise HTTPException(status_code=400, detail="Uploaded file is empty")


async def queue_consumer() -> None:
    while True:
        job_id = await queue.get()
        job = jobs.get(job_id)
        if job is None:
            queue.task_done()
            continue
        job["status"] = "processing"
        job["stage"] = "Starting Wan2.2 Animate"
        job["started_at"] = time.time()
        try:
            result = await asyncio.to_thread(
                worker.run,
                job["video_path"],
                job["image_path"],
                job["mode"],
                OUTPUT_DIR / job_id,
                lambda stage: job.update(stage=stage),
            )
            job["status"] = "succeeded"
            job["stage"] = "Inference finished"
            job["output_file"] = str(result)
            job["finished_at"] = time.time()
        except WorkerUnavailable as exc:
            job.update(status="failed", stage="Unavailable", error=str(exc), finished_at=time.time())
        except Exception as exc:  # noqa: BLE001 - expose a concise real worker failure to the UI
            job.update(status="failed", stage="Inference failed", error=str(exc), finished_at=time.time())
        finally:
            queue.task_done()
            if os.getenv("FACESTUDIO_KEEP_UPLOADS", "false").lower() != "true":
                shutil.rmtree(UPLOAD_DIR / job_id, ignore_errors=True)


@app.on_event("startup")
async def start_worker() -> None:
    global worker_task
    worker_task = asyncio.create_task(queue_consumer())


@app.on_event("shutdown")
async def stop_worker() -> None:
    if worker_task:
        worker_task.cancel()
        try:
            await worker_task
        except asyncio.CancelledError:
            pass


@app.get("/health")
def health() -> dict[str, Any]:
    return {"status": "ok", "engine": worker.status(), "queue_depth": queue.qsize()}


@app.post("/api/wan/jobs", status_code=202)
async def submit_job(
    video: UploadFile = File(...),
    reference: UploadFile = File(...),
    mode: str = Form("replace"),
) -> dict[str, str]:
    if mode not in {"replace", "animate"}:
        raise HTTPException(status_code=422, detail="mode must be 'replace' or 'animate'")
    if queue.qsize() >= int(os.getenv("FACESTUDIO_MAX_QUEUE", "4")):
        raise HTTPException(status_code=429, detail="Inference queue is full; try again later")
    job_id = uuid.uuid4().hex
    job_dir = UPLOAD_DIR / job_id
    job_dir.mkdir(parents=True, exist_ok=False)
    video_path = job_dir / f"source{Path(video.filename or '').suffix.lower()}"
    image_path = job_dir / f"reference{Path(reference.filename or '').suffix.lower()}"
    try:
        await save_upload(video, video_path, ALLOWED_VIDEO)
        await save_upload(reference, image_path, ALLOWED_IMAGE)
    except Exception:
        shutil.rmtree(job_dir, ignore_errors=True)
        raise
    jobs[job_id] = {
        "id": job_id,
        "status": "queued",
        "stage": "Waiting for inference worker",
        "mode": mode,
        "created_at": time.time(),
        "video_path": video_path,
        "image_path": image_path,
    }
    await queue.put(job_id)
    return {"id": job_id, "status": "queued"}


@app.get("/api/wan/jobs/{job_id}")
def get_job(job_id: str) -> dict[str, Any]:
    job = jobs.get(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Job not found (jobs are held in memory until this process restarts)")
    response = {key: job.get(key) for key in ("id", "status", "stage", "mode", "error", "created_at", "started_at", "finished_at")}
    if job.get("output_file"):
        response["output_url"] = f"/api/wan/jobs/{job_id}/output"
    return response


@app.get("/api/wan/jobs/{job_id}/output")
def get_output(job_id: str) -> FileResponse:
    job = jobs.get(job_id)
    if job is None or job.get("status") != "succeeded":
        raise HTTPException(status_code=404, detail="Completed output is not available")
    output = Path(job["output_file"]).resolve()
    if not output.is_relative_to(OUTPUT_DIR) or not output.is_file():
        raise HTTPException(status_code=404, detail="Output file is missing")
    return FileResponse(output, media_type="video/mp4", filename=f"facestudio-{job_id}.mp4")


@app.get("/api/wan/capabilities")
def capabilities() -> dict[str, Any]:
    return worker.status()
