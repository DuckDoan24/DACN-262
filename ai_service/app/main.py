"""FastAPI AI service: hợp đồng khớp backend Django (STT 45-47 trong sheet API).

POST /ai/v1/analyze        -> 200 kết quả (đồng bộ) | 202 {job_id} khi async=true
GET  /ai/v1/jobs/{job_id}  -> {job_id, status: pending|running|done|failed, result?, error?}
GET  /ai/v1/health         -> trạng thái service
"""
import logging
import os
from concurrent.futures import TimeoutError as FutureTimeout
from contextlib import asynccontextmanager
from pathlib import Path
from typing import List, Literal, Optional

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field

from . import __version__
from .config import Settings, get_settings
from .imaging import ImageError
from .jobs import JobStore
from .pipeline import run_pipeline

log = logging.getLogger("ai.api")


# ---------------------------------------------------------------- Schema
class AnalyzeRequest(BaseModel):
    model_config = ConfigDict(populate_by_name=True)
    image_id: int = Field(ge=1)
    image_path: str = Field(min_length=1, description="Đường dẫn tuyệt đối hoặc tương đối STORAGE_ROOT")
    case_id: Optional[int] = None
    run_async: bool = Field(default=False, alias="async")


class Point(BaseModel):
    x: float
    y: float


class Polygon(BaseModel):
    type: Literal["polygon"] = "polygon"
    points: List[Point]


class Cell(BaseModel):
    position: Polygon
    is_excluded: bool = False
    classification: Optional[Literal["normal", "abnormal"]] = None


class Spot(BaseModel):
    position: Point
    color: Literal["green", "red"]


class AnalysisResult(BaseModel):
    cells: List[Cell]
    spots: List[Spot]
    summary: dict


class JobAccepted(BaseModel):
    job_id: str
    status: Literal["pending"] = "pending"


class JobStatus(BaseModel):
    job_id: str
    status: Literal["pending", "running", "done", "failed"]
    result: Optional[AnalysisResult] = None
    error: Optional[str] = None


# ---------------------------------------------------------------- App
def create_app(settings: Optional[Settings] = None) -> FastAPI:
    cfg = settings or get_settings()
    jobs = JobStore(cfg.workers, cfg.job_ttl, cfg.max_jobs)

    @asynccontextmanager
    async def lifespan(app):
        logging.basicConfig(level=os.environ.get("LOG_LEVEL", "INFO"))
        yield

    app = FastAPI(title="FISH CDSS - AI Service", version=__version__, lifespan=lifespan)

    @app.exception_handler(RequestValidationError)
    async def _validation(_: Request, exc: RequestValidationError):
        # cùng dạng lỗi với backend: {"message", "code", "errors"}
        errors = {".".join(str(p) for p in e["loc"][1:]) or "body": [e["msg"]] for e in exc.errors()}
        return JSONResponse(status_code=422, content={"message": "Dữ liệu không hợp lệ.", "code": "VALIDATION_ERROR", "errors": errors})

    @app.exception_handler(HTTPException)
    async def _http(_: Request, exc: HTTPException):
        return JSONResponse(status_code=exc.status_code, content={"message": str(exc.detail), "code": f"HTTP_{exc.status_code}"})

    def resolve_path(raw: str) -> Path:
        """Chỉ cho đọc trong STORAGE_ROOT (chống path traversal); chấp nhận đường dẫn tuyệt đối hoặc tương đối."""
        root = cfg.storage_root.resolve()
        candidate = Path(raw)
        path = (candidate if candidate.is_absolute() else root / candidate).resolve()
        if root != path and root not in path.parents:
            raise HTTPException(400, "image_path nằm ngoài vùng lưu trữ.")
        if not path.is_file():
            raise HTTPException(404, "Không tìm thấy tệp ảnh.")
        return path

    def execute(req: AnalyzeRequest, path: Path) -> dict:
        try:
            return run_pipeline(req.image_id, path, cfg)
        except ImageError as exc:
            raise HTTPException(422, str(exc)) from exc

    @app.post("/ai/v1/analyze", response_model=AnalysisResult, responses={202: {"model": JobAccepted}})
    def analyze(req: AnalyzeRequest):
        path = resolve_path(req.image_path)
        if req.run_async:
            def task():
                try:
                    return execute(req, path)
                except HTTPException as exc:
                    raise RuntimeError(exc.detail) from exc
            job_id = jobs.submit(task)
            return JSONResponse(status_code=202, content={"job_id": job_id, "status": "pending"})
        try:
            return jobs.run_sync(lambda: execute(req, path), cfg.sync_timeout)
        except FutureTimeout:
            raise HTTPException(504, "Phân tích vượt quá thời gian cho phép; hãy gọi với async=true.")
        except HTTPException:
            raise
        except Exception as exc:  # noqa: BLE001
            log.exception("Pipeline lỗi (image %s)", req.image_id)
            raise HTTPException(500, f"Lỗi nội bộ khi phân tích: {exc}") from exc

    @app.get("/ai/v1/jobs/{job_id}", response_model=JobStatus, response_model_exclude_none=True)
    def job_status(job_id: str):
        job = jobs.get(job_id)
        if job is None:
            raise HTTPException(404, "Không tìm thấy job (đã hết hạn hoặc service đã khởi động lại).")
        return {"job_id": job_id, "status": job["status"], "result": job["result"], "error": job["error"]}

    @app.get("/ai/v1/health")
    def health():
        root = cfg.storage_root
        return {
            "status": "ok",
            "version": __version__,
            "segmenter": cfg.segmenter,
            "storage_root": str(root),
            "storage_readable": root.is_dir() and os.access(root, os.R_OK),
            "storage_writable": root.is_dir() and os.access(root, os.W_OK),
        }

    return app


app = create_app()
