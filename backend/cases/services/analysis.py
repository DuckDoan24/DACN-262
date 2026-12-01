import json
from urllib.error import URLError
from urllib.request import Request, urlopen

from django.conf import settings
from django.db import transaction
from rest_framework import serializers
from rest_framework.exceptions import APIException

from ..models import Cell, FishImage, Spot
from ..serializers import AIResultsSerializer
from .geometry import CellIndex


class AnalysisServiceUnavailable(APIException):
    status_code = 503
    default_detail = "Dịch vụ phân tích chưa được cấu hình."
    default_code = "analysis_service_unavailable"


class AnalysisServiceError(APIException):
    status_code = 502
    default_detail = "Dịch vụ phân tích trả về lỗi."
    default_code = "analysis_service_error"


def analyze_image(image: FishImage) -> dict:
    endpoint = getattr(settings, "AI_ANALYZE_URL", "")
    if not endpoint:
        raise AnalysisServiceUnavailable()

    image.status = FishImage.Status.ANALYZING
    image.save(update_fields=["status"])
    image_path = image.original_file.path if image.original_file else image.image_path
    request = Request(
        endpoint,
        data=json.dumps(
            {"image_id": image.id, "case_id": image.case_id, "image_path": image_path}
        ).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urlopen(request, timeout=getattr(settings, "AI_TIMEOUT", 30)) as response:
            result = json.loads(response.read().decode("utf-8"))
    except (URLError, TimeoutError, OSError, ValueError, UnicodeDecodeError, json.JSONDecodeError) as exc:
        image.status = FishImage.Status.FAILED
        image.save(update_fields=["status"])
        raise AnalysisServiceError() from exc

    if not isinstance(result, dict):
        image.status = FishImage.Status.FAILED
        image.save(update_fields=["status"])
        raise AnalysisServiceError()

    serializer = AIResultsSerializer(data=result)
    try:
        serializer.is_valid(raise_exception=True)
    except serializers.ValidationError as exc:
        image.status = FishImage.Status.FAILED
        image.save(update_fields=["status"])
        raise AnalysisServiceError("Dữ liệu trả về từ dịch vụ phân tích không hợp lệ.") from exc

    cells = [
        {
            "position": {"type": "polygon", "points": cell["position"]["points"]},
            "is_excluded": cell["is_excluded"],
            "classification": cell["classification"],
        }
        for cell in serializer.validated_data["cells"]
    ]
    spots = [
        {"position": spot["position"], "color": spot["color"]}
        for spot in serializer.validated_data["spots"]
    ]
    counts = {}
    for spot in spots:
        counts[spot["color"]] = counts.get(spot["color"], 0) + 1
    abnormal_cells = sum(1 for cell in cells if cell.get("classification") == "abnormal")
    summary = {
        **serializer.validated_data["summary"],
        "total_cells": len(cells),
        "total_spots": len(spots),
        "spot_distribution": counts,
        "amplification_rate": abnormal_cells / len(cells) if cells else 0,
    }

    with transaction.atomic():
        Spot.objects.filter(image=image, is_manual=False).delete()
        Cell.objects.filter(image=image, is_manual=False).delete()
        created_cells = []
        for cell_data in cells:
            created_cells.append(Cell.objects.create(
                image=image,
                position=cell_data["position"],
                is_manual=False,
                is_excluded=cell_data["is_excluded"],
                classification=cell_data["classification"],
            ))
        cell_index = CellIndex(created_cells)
        for spot_data in spots:
            cell_id = cell_index.locate(spot_data["position"]["x"], spot_data["position"]["y"])
            Spot.objects.create(
                image=image,
                cell_id=cell_id,
                position=spot_data["position"],
                color=spot_data["color"],
                is_manual=False,
            )
        image.analysis_result = {"cells": cells, "spots": spots, "summary": summary}
        image.status = FishImage.Status.ANALYZED
        image.save(update_fields=["status", "analysis_result"])

    return {"image_id": image.id, "status": image.status}
