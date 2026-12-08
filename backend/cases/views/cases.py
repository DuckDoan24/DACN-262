from pathlib import Path

from django.core.paginator import InvalidPage, Paginator
from django.db import DatabaseError, IntegrityError, transaction
from django.db.models import Q
from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from PIL import Image, UnidentifiedImageError
from rest_framework import status
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from ..audit import log
from ..exceptions import CaseLocked
from ..models import Case, Cell, FishImage, Spot
from ..permissions import IsTechnician, IsTechnicianOrDoctor, MethodPermissionsMixin
from ..serializers import (
    CaseMetadataSerializer,
    CaseSerializer,
    CaseStatusSerializer,
    CellSerializer,
    FishImageSerializer,
    FishImageUploadSerializer,
    SpotSerializer,
)
from ..services.analysis import analyze_image
from ..services.exporting import export_rows, rows_to_csv
from ..services.storage import CHANNELS, preview_path, resolve_in_storage

IMAGE_SUFFIXES = {"PNG": {".png"}, "TIFF": {".tif", ".tiff"}}


def _case_image(case_id, image_id):
    return get_object_or_404(FishImage, pk=image_id, case_id=case_id)


def _ensure_unlocked(case):
    if case.is_locked:
        raise CaseLocked()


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


class CaseListCreateView(MethodPermissionsMixin, APIView):
    permission_classes = [IsTechnicianOrDoctor]
    permissions_by_method = {"POST": [IsTechnician]}

    def get(self, request):
        cases = Case.objects.all().order_by("-created_at", "-id")
        status_filter = request.query_params.get("status")
        if status_filter:
            if status_filter not in Case.Status.values:
                raise ValidationError({"status": ["Trạng thái không hợp lệ."]})
            cases = cases.filter(status=status_filter)
        query = request.query_params.get("q", "").strip()
        if query:
            cases = cases.filter(
                Q(case_code__icontains=query)
                | Q(name__icontains=query)
                | Q(description__icontains=query)
                | Q(test_type__icontains=query)
                | Q(stain_type__icontains=query)
            )
        if "page" in request.query_params or "page_size" in request.query_params:
            try:
                page_size = int(request.query_params.get("page_size", 10))
                page_number = request.query_params.get("page", 1)
            except (TypeError, ValueError) as exc:
                raise ValidationError({"page_size": ["Phải là số nguyên dương."]}) from exc
            if not 1 <= page_size <= 100:
                raise ValidationError({"page_size": ["Giá trị phải trong khoảng 1..100."]})
            paginator = Paginator(cases, page_size)
            try:
                page = paginator.page(page_number)
            except (InvalidPage, ValueError) as exc:
                raise ValidationError({"page": ["Số trang không hợp lệ."]}) from exc
            return Response(
                {
                    "count": paginator.count,
                    "next": page.next_page_number() if page.has_next() else None,
                    "previous": page.previous_page_number() if page.has_previous() else None,
                    "results": CaseSerializer(page.object_list, many=True).data,
                }
            )
        return Response(CaseSerializer(cases, many=True).data)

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
    permission_classes = [IsTechnicianOrDoctor]
    permissions_by_method = {"PATCH": [IsTechnician], "DELETE": [IsTechnician]}

    def get(self, request, pk):
        return Response(CaseSerializer(get_object_or_404(Case, pk=pk)).data)

    def patch(self, request, pk):
        case = get_object_or_404(Case, pk=pk)
        _ensure_unlocked(case)
        serializer = CaseMetadataSerializer(case, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        try:
            with transaction.atomic():
                case = serializer.save()
        except IntegrityError as exc:
            raise ValidationError({"case_code": ["Mã hồ sơ đã tồn tại."]}) from exc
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
    permission_classes = [IsTechnician]

    def patch(self, request, pk):
        case = get_object_or_404(Case, pk=pk)
        _ensure_unlocked(case)
        serializer = CaseStatusSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        new_status = serializer.validated_data["status"]
        case.status = new_status
        update_fields = ["status", "is_locked"]
        if new_status == Case.Status.LOCKED:
            from django.utils import timezone

            case.verified_by = request.user
            case.verified_at = timezone.now()
            update_fields.extend(["verified_by", "verified_at"])
        case.save(update_fields=update_fields)
        log(request.user, f"case.status case={case.id} status={case.status}")
        return Response(CaseSerializer(case).data)


class CaseImagesView(MethodPermissionsMixin, APIView):
    permission_classes = [IsTechnicianOrDoctor]
    permissions_by_method = {"POST": [IsTechnician]}

    def get(self, request, pk):
        case = get_object_or_404(Case, pk=pk)
        return Response(FishImageSerializer(case.images.all().order_by("id"), many=True).data)

    def post(self, request, pk):
        case = get_object_or_404(Case, pk=pk)
        _ensure_unlocked(case)
        serializer = FishImageUploadSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        uploaded_file = serializer.validated_data["original_file"]
        uploaded_file.seek(0)
        try:
            with Image.open(uploaded_file) as image_file:
                image_format = image_file.format
                width, height = image_file.size
                image_file.verify()
        except (UnidentifiedImageError, OSError) as exc:
            raise ValidationError({"original_file": ["Tệp không phải ảnh hợp lệ."]}) from exc
        if Path(uploaded_file.name).suffix.lower() not in IMAGE_SUFFIXES.get(image_format, set()):
            raise ValidationError({"original_file": ["Định dạng ảnh không được hỗ trợ."]})

        uploaded_file.seek(0)
        try:
            with transaction.atomic():
                fish_image = FishImage.objects.create(
                    case=case,
                    original_file=uploaded_file,
                    width=width,
                    height=height,
                )
                log(request.user, f"image.upload case={case.id} image={fish_image.id}")
        except DatabaseError:
            if "fish_image" in locals() and fish_image.original_file:
                fish_image.original_file.delete(save=False)
            raise
        return Response(FishImageSerializer(fish_image).data, status=status.HTTP_201_CREATED)


class CaseImageDetailView(MethodPermissionsMixin, APIView):
    permission_classes = [IsTechnicianOrDoctor]
    permissions_by_method = {"DELETE": [IsTechnician]}

    def get(self, request, pk, img_id):
        return Response(FishImageSerializer(_case_image(pk, img_id)).data)

    def delete(self, request, pk, img_id):
        case = get_object_or_404(Case, pk=pk)
        _ensure_unlocked(case)
        image = _case_image(pk, img_id)
        image_id, image_path = image.id, image.image_path
        image.delete()
        _remove_image_files(image_id, image_path)
        image.original_file.delete(save=False)
        log(request.user, f"image.delete case={case.id} image={img_id}")
        return Response(status=status.HTTP_204_NO_CONTENT)


class ImageAnalyzeView(APIView):
    permission_classes = [IsTechnicianOrDoctor]

    def post(self, request, pk, img_id):
        case = get_object_or_404(Case, pk=pk)
        _ensure_unlocked(case)
        image = _case_image(pk, img_id)
        result = analyze_image(image)
        log(request.user, f"image.analyze case={case.id} image={image.id}")
        return Response(result)


class ImageAnalysisStatusView(APIView):
    permission_classes = [IsTechnicianOrDoctor]

    def get(self, request, pk, img_id):
        image = _case_image(pk, img_id)
        api_status = {
            FishImage.Status.UPLOADED: "pending",
            FishImage.Status.ANALYZING: "running",
            FishImage.Status.ANALYZED: "completed",
            FishImage.Status.FAILED: "failed",
        }[image.status]
        return Response({"image_id": image.id, "status": api_status, "image_status": image.status})


class ImageAnalysisSummaryView(APIView):
    permission_classes = [IsTechnicianOrDoctor]

    def get(self, request, pk, img_id):
        image = _case_image(pk, img_id)
        result = image.analysis_result or {}
        cells = result.get("cells", [])
        spots = result.get("spots", [])
        distribution = {}
        for spot in spots:
            color = spot.get("color", "unknown")
            distribution[color] = distribution.get(color, 0) + 1
        abnormal_cells = sum(
            1 for cell in cells if cell.get("classification") == "abnormal"
        )
        summary = {
            "image_id": image.id,
            "image_status": image.status,
            "total_cells": len(cells),
            "total_spots": len(spots),
            "spot_distribution": distribution,
            "amplification_rate": (abnormal_cells / len(cells)) if cells else 0,
        }
        summary.update(result.get("summary", {}))
        return Response(summary)


class ImageResultsView(APIView):
    permission_classes = [IsTechnicianOrDoctor]

    def get(self, request, pk, img_id):
        image = _case_image(pk, img_id)
        if image.analysis_result and ("cells" in image.analysis_result or "spots" in image.analysis_result):
            return Response(
                {
                    "image_id": image.id,
                    "cells": image.analysis_result.get("cells", []),
                    "spots": image.analysis_result.get("spots", []),
                }
            )
        cells = Cell.objects.filter(image=image).order_by("id")
        spots = Spot.objects.filter(image=image).order_by("id")
        return Response(
            {
                "image_id": image.id,
                "cells": CellSerializer(cells, many=True).data,
                "spots": SpotSerializer(spots, many=True).data,
            }
        )


class CaseExportCsvView(APIView):
    permission_classes = [IsTechnicianOrDoctor]

    def get(self, request, pk):
        case = get_object_or_404(Case, pk=pk)
        rows = export_rows(case, "all")
        response = HttpResponse(rows_to_csv(rows), content_type="text/csv; charset=utf-8")
        response["Content-Disposition"] = f'attachment; filename="case_{case.id}_cells.csv"'
        return response
