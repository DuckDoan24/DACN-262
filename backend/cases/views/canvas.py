from io import BytesIO

from django.db import transaction
from django.db.models import Count
from django.http import FileResponse, HttpResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from PIL import Image
from rest_framework import status
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from ..audit import log
from ..exceptions import Conflict
from ..models import AnnotationDraft, Case, Cell, FishImage, Spot
from ..permissions import IsDoctor, IsTechnicianOrDoctor, MethodPermissionsMixin
from ..serializers import (
    AnnotationsSerializer, CaseSerializer, CellSerializer, CellUpdateSerializer, SpotCreateSerializer,
    SpotSerializer,
)
from ..services.canvas import (
    canvas_payload, cells_qs, lock_case_row, mark_modified, plain, reassign_spots, sync_annotations,
)
from ..services.classification import persist_classification
from ..services.geometry import CellIndex
from ..services.previews import ensure_previews
from ..services.storage import CHANNELS, preview_path

TILE_SIZE = 256


def _image_or_404(pk):
    return get_object_or_404(FishImage.objects.select_related("case"), pk=pk)


class CanvasView(APIView):
    """GET /images/{id}/canvas (FR-16)"""

    permission_classes = [IsTechnicianOrDoctor]

    def get(self, request, pk):
        return Response(canvas_payload(_image_or_404(pk)))


class ChannelImageView(APIView):
    """GET /images/{id}/channels/{channel} (FR-16, FR-17)"""

    permission_classes = [IsTechnicianOrDoctor]

    def get(self, request, pk, channel):
        if channel not in CHANNELS:
            raise NotFound()
        image = get_object_or_404(FishImage, pk=pk)
        ensure_previews(image)  # ảnh cũ chưa có preview: tạo bù một lần
        path = preview_path(pk, channel)
        if not path.is_file():
            raise NotFound("Chưa có ảnh xem trước cho kênh này.")

        q = request.query_params
        if all(q.get(k) is None for k in ("z", "x", "y")):
            response = FileResponse(open(path, "rb"), content_type="image/png")
            response["Cache-Control"] = "private, max-age=300"
            return response

        try:
            z, x, y = int(q["z"]), int(q["x"]), int(q["y"])
        except (KeyError, ValueError):
            raise ValidationError({"tile": ["Cần đủ z, x, y là số nguyên."]})
        if not (0 <= z <= 8 and x >= 0 and y >= 0):
            raise ValidationError({"tile": ["z phải trong 0..8; x, y >= 0."]})

        scale, span = 2**z, TILE_SIZE * 2**z
        with Image.open(path) as im:
            w, h = im.size
            box = (x * span, y * span, min(w, (x + 1) * span), min(h, (y + 1) * span))
            if box[0] >= w or box[1] >= h:
                raise NotFound("Tile nằm ngoài ảnh.")
            tile = im.crop(box).resize(
                (max(1, (box[2] - box[0]) // scale), max(1, (box[3] - box[1]) // scale)), Image.LANCZOS
            )
            buf = BytesIO()
            tile.save(buf, "PNG")
        response = HttpResponse(buf.getvalue(), content_type="image/png")
        response["Cache-Control"] = "private, max-age=300"
        return response


class ImageSpotsView(MethodPermissionsMixin, APIView):
    """GET (FR-16) / POST (FR-18) /images/{id}/spots"""

    permission_classes = [IsTechnicianOrDoctor]
    permissions_by_method = {"GET": [IsTechnicianOrDoctor], "POST": [IsDoctor]}

    def get(self, request, pk):
        image = _image_or_404(pk)
        qs = Spot.objects.filter(image=image).order_by("id")
        color = request.query_params.get("color")
        if color:
            if color not in Spot.Color.values:
                raise ValidationError({"color": [f"Giá trị hợp lệ: {', '.join(Spot.Color.values)}."]})
            qs = qs.filter(color=color)
        cell_id = request.query_params.get("cell_id")
        if cell_id:
            if not cell_id.isdigit():
                raise ValidationError({"cell_id": ["Phải là số nguyên."]})
            qs = qs.filter(cell_id=int(cell_id))
        return Response({"data": SpotSerializer(qs, many=True).data})

    def post(self, request, pk):
        image = _image_or_404(pk)
        with transaction.atomic():
            lock_case_row(image.case_id) 
            ser = SpotCreateSerializer(data=request.data, context={"image": image})
            ser.is_valid(raise_exception=True)
            pos = plain(ser.validated_data["position"])

            cell_id = CellIndex(Cell.objects.filter(image=image)).locate(pos["x"], pos["y"])
            spot = Spot.objects.create(
                image=image, cell_id=cell_id, position=pos, color=ser.validated_data["color"], is_manual=True
            )
            mark_modified(image)
            log(request.user, f"spot.add image={image.id} spot={spot.id} color={spot.color}")

        warning, counts = None, None
        if cell_id is None:
            warning = "Đốm nằm ngoài ranh giới tế bào, không được tính vào kết quả phân nhóm."
        else:
            counts = dict(Spot.objects.filter(cell_id=cell_id).values_list("color").annotate(n=Count("id")))
            if Cell.objects.filter(pk=cell_id, is_excluded=True).exists():
                warning = "Đốm nằm trong tế bào đã bị loại trừ, không được tính vào kết quả phân nhóm."
        return Response(
            {
                "spot": SpotSerializer(spot).data,
                "warning": warning,
                "cell_spot_count": sum(counts.values()) if counts is not None else None,
                "cell_spot_counts": counts,
            },
            status=status.HTTP_201_CREATED,
        )


class SpotDetailView(APIView):
    """DELETE /spots/{id} (FR-18)"""

    permission_classes = [IsDoctor]

    def delete(self, request, pk):
        spot = get_object_or_404(Spot.objects.select_related("image"), pk=pk)
        with transaction.atomic():
            lock_case_row(spot.image.case_id)
            mark_modified(spot.image)
            log(request.user, f"spot.delete image={spot.image_id} spot={spot.id}")
            spot.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class ImageCellsView(APIView):
    """GET /images/{id}/cells (FR-16)"""

    permission_classes = [IsTechnicianOrDoctor]

    def get(self, request, pk):
        image = _image_or_404(pk)
        qs = cells_qs(image)
        if request.query_params.get("include_excluded", "true").lower() in ("false", "0"):
            qs = qs.filter(is_excluded=False)
        return Response({"data": CellSerializer(qs, many=True).data})


def _cell_response(pk):
    return Response(CellSerializer(Cell.objects.filter(pk=pk).annotate(spot_count=Count("spots")).get()).data)


class CellDetailView(APIView):
    """PATCH: chỉnh ranh giới (FR-19). DELETE: loại nhân hỏng, soft delete (FR-19)."""

    permission_classes = [IsDoctor]

    def patch(self, request, pk):
        cell = get_object_or_404(Cell.objects.select_related("image"), pk=pk)
        with transaction.atomic():
            lock_case_row(cell.image.case_id)
            ser = CellUpdateSerializer(data=request.data)
            ser.is_valid(raise_exception=True)
            cell.position = plain(ser.validated_data["position"])
            cell.save(update_fields=["position"])
            reassign_spots(cell.image)
            mark_modified(cell.image)
            log(request.user, f"cell.update image={cell.image_id} cell={cell.id}")
        return _cell_response(cell.pk)

    def delete(self, request, pk):
        return _set_excluded(request, pk, True, "cell.exclude")


class CellRestoreView(APIView):
    """POST /cells/{id}/restore (FR-19)"""

    permission_classes = [IsDoctor]

    def post(self, request, pk):
        return _set_excluded(request, pk, False, "cell.restore")


def _set_excluded(request, pk, excluded: bool, action: str):
    cell = get_object_or_404(Cell.objects.select_related("image"), pk=pk)
    with transaction.atomic():
        lock_case_row(cell.image.case_id)
        cell.is_excluded = excluded
        cell.save(update_fields=["is_excluded"])
        reassign_spots(cell.image)
        mark_modified(cell.image)
        log(request.user, f"{action} image={cell.image_id} cell={cell.id}")
    return _cell_response(cell.pk)


class AnnotationDraftView(APIView):
    """PUT: tự động lưu nháp mỗi 30 giây (FR-20). GET: khôi phục bản nháp (FR-20)."""

    permission_classes = [IsDoctor]

    def put(self, request, pk):
        image = _image_or_404(pk)
        ser = AnnotationsSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        with transaction.atomic():
            lock_case_row(image.case_id)
            draft, _ = AnnotationDraft.objects.update_or_create(
                image=image, defaults={"payload": plain(ser.validated_data), "saved_by": request.user}
            )
        return Response({"saved_at": draft.saved_at})

    def get(self, request, pk):
        """404 nếu ảnh không tồn tại hoặc chưa có nháp (nháp bị xóa sau khi lưu chính thức hoặc khóa ca)."""
        image = _image_or_404(pk)
        draft = AnnotationDraft.objects.filter(image=image).first()
        if draft is None:
            raise NotFound("Chưa có bản nháp.")
        payload = draft.payload or {}
        return Response({
            "cells": payload.get("cells", []),
            "spots": payload.get("spots", []),
            "saved_at": draft.saved_at,
            "payload": payload,  # giữ để tương thích bản cũ
        })


class AnnotationsView(APIView):
    """PUT /images/{id}/annotations: 'Lưu thay đổi' (FR-20)"""

    permission_classes = [IsDoctor]

    def put(self, request, pk):
        image = _image_or_404(pk)
        ser = AnnotationsSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        with transaction.atomic():
            lock_case_row(image.case_id)
            sync_annotations(image, ser.validated_data)
            log(request.user, f"annotations.save image={image.id}")
        image.refresh_from_db()
        return Response(canvas_payload(image))


class CaseLockView(APIView):
    """POST /cases/{id}/lock: phê duyệt và khóa kết quả (FR-20)"""

    permission_classes = [IsDoctor]

    def post(self, request, pk):
        with transaction.atomic():
            case = get_object_or_404(Case.objects.select_for_update(), pk=pk)
            if case.is_locked:
                raise Conflict("Ca đã được khóa trước đó.")
            if FishImage.objects.filter(case=case, status=FishImage.Status.ANALYZING).exists():
                raise Conflict("Ca đang được phân tích, chưa thể khóa.")
            if not Cell.objects.filter(image__case=case).exists():
                raise Conflict("Ca chưa có kết quả phân tích để khóa.")
            persist_classification(case)
            AnnotationDraft.objects.filter(image__case=case).delete()  # khóa ca: bỏ mọi nháp còn lại
            case.status = Case.Status.COMPLETED  # chuyên gia xác nhận => Đã hoàn thành (và khóa)
            case.verified_by = request.user
            case.verified_at = timezone.now()
            case.save(update_fields=["status", "verified_by", "verified_at"])
            log(request.user, f"case.lock case={case.id}")
        return Response(CaseSerializer(case).data)
