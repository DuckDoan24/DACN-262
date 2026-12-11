import json
import logging
import threading
import time
from urllib.error import URLError
from urllib.request import Request, urlopen

from django.conf import settings
from django.db import close_old_connections, connections, transaction
from rest_framework import serializers
from rest_framework.exceptions import APIException

from ..exceptions import Conflict
from ..models import Cell, FishImage, Spot
from ..serializers import AIResultsSerializer
from .canvas import next_cell_index, reassign_spots
from .geometry import CellIndex

logger = logging.getLogger(__name__)


class AnalysisServiceUnavailable(APIException):
    status_code = 503
    default_detail = "Dịch vụ phân tích chưa được cấu hình hoặc không khả dụng."
    default_code = "analysis_service_unavailable"


class AnalysisServiceError(APIException):
    status_code = 502
    default_detail = "Dịch vụ phân tích trả về lỗi."
    default_code = "analysis_service_error"


# ---------------------------------------------------------------- trạng thái
def api_status(image: FishImage) -> str:
    """Trạng thái theo sheet API: pending | running | done | failed."""
    return {
        FishImage.Status.UPLOADED: "pending",
        FishImage.Status.ANALYZING: "running",
        FishImage.Status.ANALYZED: "done",
        FishImage.Status.FAILED: "failed",
    }[image.status]


def status_payload(image: FishImage) -> dict:
    return {
        "image_id": image.id,
        "status": api_status(image),
        "image_status": image.status,
        "case_status": image.case.status,
    }


# ---------------------------------------------------------------- gọi AI service
def _jobs_url() -> str:
    explicit = getattr(settings, "AI_JOBS_URL", "")
    if explicit:
        return explicit.rstrip("/") + "/"
    return settings.AI_ANALYZE_URL.rsplit("/", 1)[0] + "/jobs/"


def _http_json(url, payload=None):
    request = Request(
        url,
        data=json.dumps(payload).encode("utf-8") if payload is not None else None,
        headers={"Content-Type": "application/json"},
        method="POST" if payload is not None else "GET",
    )
    with urlopen(request, timeout=getattr(settings, "AI_TIMEOUT", 30)) as response:
        body = json.loads(response.read().decode("utf-8"))
    if not isinstance(body, dict):
        raise ValueError("AI response is not an object")
    return body


def _call_ai(image: FishImage) -> dict:
    """POST /ai/v1/analyze. Nếu AI trả job_id (202) thì poll GET /ai/v1/jobs/{job_id} tới khi xong."""
    image_path = image.original_file.path if image.original_file else image.image_path
    body = _http_json(
        settings.AI_ANALYZE_URL,
        {"image_id": image.id, "case_id": image.case_id, "image_path": image_path, "async": False},
    )
    if "cells" in body or "spots" in body:
        return body
    job_id = body.get("job_id")
    if not job_id:
        raise AnalysisServiceError("Phản hồi AI không có kết quả hoặc job_id.")

    deadline = time.monotonic() + getattr(settings, "AI_JOB_TIMEOUT", 300)
    interval = getattr(settings, "AI_POLL_INTERVAL", 1.0)
    while time.monotonic() < deadline:
        job = _http_json(f"{_jobs_url()}{job_id}")
        state = str(job.get("status", "")).lower()
        if state in ("done", "completed", "success"):
            result = job.get("result")
            if not isinstance(result, dict):
                raise AnalysisServiceError("Job AI hoàn tất nhưng không có result.")
            return result
        if state in ("failed", "error"):
            raise AnalysisServiceError("Job AI thất bại.")
        time.sleep(interval)
    raise AnalysisServiceError("Hết thời gian chờ job AI.")


def _save_results(image: FishImage, result: dict):
    serializer = AIResultsSerializer(data=result)
    try:
        serializer.is_valid(raise_exception=True)
    except serializers.ValidationError as exc:
        raise AnalysisServiceError("Dữ liệu trả về từ dịch vụ phân tích không hợp lệ.") from exc

    cells = [
        {
            "position": {"type": "polygon", "points": cell["position"]["points"]},
            "is_excluded": cell["is_excluded"],
            "classification": cell["classification"],
        }
        for cell in serializer.validated_data["cells"]
    ]
    spots = [{"position": s["position"], "color": s["color"]} for s in serializer.validated_data["spots"]]
    counts = {}
    for spot in spots:
        counts[spot["color"]] = counts.get(spot["color"], 0) + 1
    summary = {
        **serializer.validated_data["summary"],
        "total_cells": len(cells),
        "total_spots": len(spots),
        "spots_by_color": counts,
    }

    with transaction.atomic():
        Spot.objects.filter(image=image, is_manual=False).delete()
        Cell.objects.filter(image=image, is_manual=False).delete()
        first_index = next_cell_index(image)  # còn nhân thủ công thì đánh tiếp sau chúng; không thì bắt đầu từ 1
        created = [
            Cell.objects.create(
                image=image, index=first_index + n, position=c["position"], is_manual=False,
                is_excluded=c["is_excluded"], classification=c["classification"],
            )
            for n, c in enumerate(cells)
        ]
        index = CellIndex(Cell.objects.filter(image=image))
        Spot.objects.bulk_create([
            Spot(
                image=image,
                cell_id=index.locate(s["position"]["x"], s["position"]["y"]),
                position=s["position"], color=s["color"], is_manual=False,
            )
            for s in spots
        ])
        reassign_spots(image)  # đốm thủ công cũ được gán lại vào nhân mới
        image.analysis_result = {"cells": cells, "spots": spots, "summary": summary}
        image.status = FishImage.Status.ANALYZED
        image.is_modified = False
        image.save(update_fields=["status", "analysis_result", "is_modified"])
    return created


def run_analysis(image_id: int):
    """Chạy toàn bộ pipeline cho một ảnh. Không ném lỗi: lỗi được ghi vào trạng thái 'failed'."""
    image = FishImage.objects.select_related("case").get(pk=image_id)
    try:
        _save_results(image, _call_ai(image))
    except (URLError, TimeoutError, OSError, ValueError, json.JSONDecodeError, APIException) as exc:
        logger.warning("Analysis failed for image %s: %s", image_id, exc)
        FishImage.objects.filter(pk=image_id).update(status=FishImage.Status.FAILED)
    except Exception:  # không để ảnh kẹt ở 'analyzing'
        logger.exception("Unexpected analysis error for image %s", image_id)
        FishImage.objects.filter(pk=image_id).update(status=FishImage.Status.FAILED)


def _thread_main(image_id: int):
    try:
        run_analysis(image_id)
    finally:
        connections.close_all()


def start_analysis(image: FishImage) -> FishImage:
    """POST /images/{id}/analyze: đặt 'analyzing' rồi chạy nền. 503 nếu chưa cấu hình AI, 409 nếu đang chạy."""
    if not getattr(settings, "AI_ANALYZE_URL", ""):
        raise AnalysisServiceUnavailable()
    with transaction.atomic():
        locked = FishImage.objects.select_for_update().select_related("case").get(pk=image.pk)
        if locked.status == FishImage.Status.ANALYZING:
            raise Conflict("Ảnh đang được phân tích.")
        locked.status = FishImage.Status.ANALYZING
        locked.save(update_fields=["status"])
    if getattr(settings, "ANALYSIS_RUN_INLINE", False):
        run_analysis(locked.pk)
    else:
        close_old_connections()
        threading.Thread(target=_thread_main, args=(locked.pk,), daemon=True).start()
    return FishImage.objects.select_related("case").get(pk=locked.pk)
