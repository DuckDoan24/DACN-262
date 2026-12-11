import logging
from pathlib import Path

from django.conf import settings
from django.db import DatabaseError, IntegrityError, transaction
from django.db.models import Q
from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from PIL import Image, UnidentifiedImageError
from rest_framework import status
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from config.pagination import paginate

from ..audit import log
from ..exceptions import CaseLocked, UnsupportedFileType
from ..models import Case, FishImage
from ..permissions import IsTechnician, IsTechnicianOrDoctor, MethodPermissionsMixin
from ..serializers import (
    CaseMetadataSerializer,
    CaseSerializer,
    CaseStatusSerializer,
    CaseUpdateSerializer,
    FishImageSerializer,
    FishImageUploadSerializer,
)
from ..services.analysis import AnalysisServiceUnavailable, start_analysis, status_payload
from ..services.anonymize import anonymous_filename
from ..services.classification import build_image_summary
from ..services.previews import PreviewError, generate_previews, remove_previews
from ..services.storage import CHANNELS, preview_path, resolve_in_storage

logger = logging.getLogger(__name__)
IMAGE_SUFFIXES = {"PNG": {".png"}, "TIFF": {".tif", ".tiff"}}
TIFF_SUFFIXES = {".tif", ".tiff"}


def _ensure_unlocked(case):
    if case.is_locked:
        raise CaseLocked()


def _image_or_404(pk):
    return get_object_or_404(FishImage.objects.select_related("case"), pk=pk)


def _stored_image_path(relative_path):
    try:
        return resolve_in_storage(relative_path)
    except ValueError as exc:
        raise NotFound("Đường dẫn ảnh không hợp lệ.") from exc


def _remove_image_files(image_id, image_path):
    if image_path:
        _stored_image_path(image_path).unlink(missing_ok=True)
    for channel in CHANNELS:
        preview_path(image_id, channel).unlink(missing_ok=True)


def _read_image_info(uploaded_file, suffix):
    """Trả (width, height). Pillow trước; TIFF đa kênh mà Pillow không đọc được thì dùng tifffile."""
    uploaded_file.seek(0)
    try:
        with Image.open(uploaded_file) as image_file:
            image_format = image_file.format
            width, height = image_file.size
            image_file.verify()
        if suffix not in IMAGE_SUFFIXES.get(image_format, set()):
            raise UnsupportedFileType("Định dạng ảnh không khớp với phần mở rộng tệp.")
        return width, height
    except (UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombError) as exc:
        if suffix in TIFF_SUFFIXES:
            try:
                import tifffile

                uploaded_file.seek(0)
                with tifffile.TiffFile(uploaded_file) as tif:
                    series = tif.series[0]
                    return int(series.shape[series.axes.index("X")]), int(series.shape[series.axes.index("Y")])
            except Exception:  # noqa: BLE001 - không đọc được bằng cả hai thư viện
                pass
        raise UnsupportedFileType("Tệp không phải ảnh hợp lệ.") from exc


CASE_ORDERING_FIELDS = {
    "created_at", "updated_at", "name", "case_code", "sample_date", "status", "test_type",
}


def _parse_ordering(raw):
    """ordering=-created_at hoặc ordering=status,-name (tiền tố '-' = giảm dần). Trường lạ -> 422."""
    fields = []
    for part in raw.split(","):
        part = part.strip()
        if not part:
            continue
        if part.lstrip("-") not in CASE_ORDERING_FIELDS:
            raise ValidationError({"ordering": [f"Chỉ hỗ trợ: {', '.join(sorted(CASE_ORDERING_FIELDS))} (thêm '-' để giảm dần)."]})
        fields.append(part)
    return fields


def _display_filename(raw_name: str) -> str:
    """Tên tệp gốc để hiển thị: bỏ đường dẫn (kể cả kiểu Windows) và ký tự điều khiển, tối đa 255 ký tự (giữ phần mở rộng)."""
    name = Path((raw_name or "").replace("\\", "/")).name
    name = "".join(ch for ch in name if ch.isprintable()).strip()
    if len(name) > 255:
        suffix = Path(name).suffix[:20]
        name = name[: 255 - len(suffix)] + suffix
    return name or "image"


def _auto_analyze(image):
    """Xác nhận tải ảnh = tự động chạy phân tích AI (nền). Lỗi khi khởi động phân tích không làm hỏng việc tải ảnh:
    ảnh vẫn được lưu và có thể bấm phân tích lại."""
    if not getattr(settings, "AUTO_ANALYZE_ON_UPLOAD", True):
        return image
    try:
        return start_analysis(image)
    except AnalysisServiceUnavailable:
        logger.warning("Chưa cấu hình AI_ANALYZE_URL: bỏ qua tự động phân tích ảnh %s.", image.id)
    except Exception:  # noqa: BLE001
        logger.exception("Không khởi động được phân tích tự động cho ảnh %s.", image.id)
    return image


class CaseListCreateView(MethodPermissionsMixin, APIView):
    """GET /cases (KTV, CG) | POST /cases (KTV)"""

    permission_classes = [IsTechnicianOrDoctor]
    permissions_by_method = {"POST": [IsTechnician]}

    def get(self, request):
        cases = Case.objects.all()
        status_filter = request.query_params.get("status")
        if status_filter:
            status_filter = "completed" if status_filter == "locked" else status_filter  # tên cũ
            if status_filter not in Case.Status.values:
                raise ValidationError({"status": ["Trạng thái không hợp lệ."]})
            cases = cases.filter(status=status_filter)
        test_type = request.query_params.get("test_type", "").strip()
        if test_type:
            cases = cases.filter(test_type__iexact=test_type)
        ordering = _parse_ordering(request.query_params.get("ordering", "")) or ["-created_at"]
        cases = cases.order_by(*ordering, "-id")  # -id làm khóa phụ để phân trang ổn định
        query = request.query_params.get("q", "").strip()
        if query:
            cases = cases.filter(
                Q(case_code__icontains=query)
                | Q(name__icontains=query)
                | Q(description__icontains=query)
                | Q(test_type__icontains=query)
                | Q(stain_type__icontains=query)
            )
        return paginate(request, cases, lambda items: CaseSerializer(items, many=True).data)

    def post(self, request):
        serializer = CaseMetadataSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            with transaction.atomic():
                case = serializer.save(created_by=request.user)
        except IntegrityError as exc:
            raise ValidationError({"case_code": ["Mã hồ sơ đã tồn tại."]}) from exc
        log(request.user, f"case.create case={case.id}")
        return Response(CaseSerializer(case).data, status=status.HTTP_201_CREATED)


class CaseDetailView(MethodPermissionsMixin, APIView):
    """GET (KTV, CG) | PATCH metadata (KTV) | DELETE (KTV)"""

    permission_classes = [IsTechnicianOrDoctor]
    permissions_by_method = {"PATCH": [IsTechnician], "DELETE": [IsTechnician]}

    def get(self, request, pk):
        return Response(CaseSerializer(get_object_or_404(Case, pk=pk)).data)

    def patch(self, request, pk):
        case = get_object_or_404(Case, pk=pk)
        _ensure_unlocked(case)
        serializer = CaseUpdateSerializer(case, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        case = serializer.save()
        log(request.user, f"case.update case={case.id}")
        return Response(CaseSerializer(case).data)

    def delete(self, request, pk):
        case = get_object_or_404(Case, pk=pk)
        _ensure_unlocked(case)
        images = list(case.images.all())
        case.delete()
        for image in images:
            _remove_image_files(image.id, image.image_path)
            image.original_file.delete(save=False)
        log(request.user, f"case.delete case={pk}")
        return Response(status=status.HTTP_204_NO_CONTENT)


class CaseStatusView(APIView):
    """PATCH /cases/{id}/status (KTV): chỉ nhận pending. Hoàn thành (completed) chỉ qua POST /cases/{id}/lock."""

    permission_classes = [IsTechnician]

    def patch(self, request, pk):
        case = get_object_or_404(Case, pk=pk)
        _ensure_unlocked(case)
        serializer = CaseStatusSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        case.status = serializer.validated_data["status"]
        case.save(update_fields=["status"])
        log(request.user, f"case.status case={case.id} status={case.status}")
        return Response(CaseSerializer(case).data)


class CaseImagesView(MethodPermissionsMixin, APIView):
    """GET /cases/{caseId}/images (KTV, CG) | POST /cases/{caseId}/images (KTV, multipart field `file`)"""

    permission_classes = [IsTechnicianOrDoctor]
    permissions_by_method = {"POST": [IsTechnician]}

    def get(self, request, pk):
        case = get_object_or_404(Case, pk=pk)
        return Response({"data": FishImageSerializer(case.images.all().order_by("id"), many=True).data})

    def post(self, request, pk):
        case = get_object_or_404(Case, pk=pk)
        _ensure_unlocked(case)
        payload = {"file": request.data.get("file") or request.data.get("original_file")}  # original_file: tên cũ
        serializer = FishImageUploadSerializer(data=payload)
        serializer.is_valid(raise_exception=True)
        uploaded_file = serializer.validated_data["file"]
        suffix = Path(uploaded_file.name).suffix.lower()
        width, height = _read_image_info(uploaded_file, suffix)

        display_name = _display_filename(uploaded_file.name)  # tên gốc, chỉ để hiển thị
        uploaded_file.seek(0)
        uploaded_file.name = anonymous_filename(uploaded_file.name)  # tên gốc có thể chứa định danh bệnh nhân
        fish_image = None
        try:
            with transaction.atomic():
                fish_image = FishImage.objects.create(
                    case=case, name=display_name, original_file=uploaded_file, width=width, height=height
                )
                try:
                    generate_previews(fish_image)  # PNG 8-bit tạo ngay khi tải lên, không chờ AI
                except PreviewError as exc:
                    raise UnsupportedFileType(f"Không tạo được ảnh xem trước: {exc}") from exc
                log(request.user, f"image.upload case={case.id} image={fish_image.id}")
        except Exception:
            if fish_image is not None:  # giao dịch đã hoàn tác: dọn tệp đã ghi ra đĩa
                remove_previews(fish_image.id)
                if fish_image.original_file:
                    fish_image.original_file.delete(save=False)
            raise
        fish_image = _auto_analyze(fish_image)
        return Response(FishImageSerializer(fish_image).data, status=status.HTTP_201_CREATED)


class ImageDetailView(MethodPermissionsMixin, APIView):
    """GET /images/{id} (KTV, CG) | DELETE /images/{id} (KTV)"""

    permission_classes = [IsTechnicianOrDoctor]
    permissions_by_method = {"DELETE": [IsTechnician]}

    def get(self, request, pk):
        return Response(FishImageSerializer(_image_or_404(pk)).data)

    def delete(self, request, pk):
        image = _image_or_404(pk)
        case = image.case
        _ensure_unlocked(case)
        image_id, image_path = image.id, image.image_path
        image.delete()
        _remove_image_files(image_id, image_path)
        image.original_file.delete(save=False)
        log(request.user, f"image.delete case={case.id} image={image_id}")
        return Response(status=status.HTTP_204_NO_CONTENT)


class ImageAnalyzeView(APIView):
    """POST /images/{id}/analyze (KTV, CG): 202 + trạng thái; kết quả theo dõi qua analysis-status."""

    permission_classes = [IsTechnicianOrDoctor]

    def post(self, request, pk):
        image = _image_or_404(pk)
        _ensure_unlocked(image.case)
        image = start_analysis(image)
        log(request.user, f"image.analyze case={image.case_id} image={image.id}")
        return Response(status_payload(image), status=status.HTTP_202_ACCEPTED)


class ImageAnalysisStatusView(APIView):
    """GET /images/{id}/analysis-status: pending | running | done | failed"""

    permission_classes = [IsTechnicianOrDoctor]

    def get(self, request, pk):
        return Response(status_payload(_image_or_404(pk)))


class ImageAnalysisSummaryView(APIView):
    """GET /images/{id}/analysis-summary: tính từ dữ liệu hiện hành (đã gồm chỉnh sửa)."""

    permission_classes = [IsTechnicianOrDoctor]

    def get(self, request, pk):
        return Response(build_image_summary(_image_or_404(pk)))
