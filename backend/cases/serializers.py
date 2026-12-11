import math
from pathlib import Path

from django.conf import settings
from django.db.models import Q
from rest_framework import serializers

from .exceptions import PayloadTooLarge, UnsupportedFileType
from .models import Case, Cell, ClassificationRule, FishImage, Report, Spot
from .services.anonymize import anonymize_text
from .services.geometry import points_to_polygon


# ---------- Hình học ----------
class PointSerializer(serializers.Serializer):
    x = serializers.FloatField()
    y = serializers.FloatField()

    def validate(self, attrs):
        if not all(math.isfinite(v) for v in attrs.values()):
            raise serializers.ValidationError("Tọa độ phải là số hữu hạn.")
        return attrs


class PolygonSerializer(serializers.Serializer):
    type = serializers.ChoiceField(choices=["polygon"], default="polygon")
    points = PointSerializer(many=True)

    def validate_points(self, points):
        try:
            points_to_polygon(points)
        except ValueError as exc:
            raise serializers.ValidationError(str(exc))
        return points


def check_in_image(image: FishImage, point):
    if image.width and image.height and not (0 <= point["x"] <= image.width and 0 <= point["y"] <= image.height):
        raise serializers.ValidationError("Tọa độ nằm ngoài kích thước ảnh.")


# ---------- Đọc ----------
class CaseSerializer(serializers.ModelSerializer):
    images = serializers.SerializerMethodField()

    class Meta:
        model = Case
        fields = [
            "id", "case_code", "name", "description", "test_type", "sample_date", "sample_collected_at",
            "magnification", "stain_type", "status", "is_locked", "result", "expected_result", "created_by",
            "created_at", "updated_at", "verified_by", "verified_at", "images",
        ]
        read_only_fields = ["id", "is_locked", "created_by", "created_at", "updated_at", "verified_by", "verified_at"]

    def get_images(self, obj):
        return FishImageSerializer(obj.images.all().order_by("id"), many=True).data


MAGNIFICATIONS = ["40x", "63x", "100x"]


class CaseMetadataSerializer(serializers.ModelSerializer):
    """POST /cases (FR-07): mã mẫu (name hoặc case_code), test_type và sample_date bắt buộc."""

    case_code = serializers.CharField(max_length=150, required=False)
    name = serializers.CharField(max_length=150, required=False)
    test_type = serializers.CharField(max_length=100)
    sample_date = serializers.DateField()
    magnification = serializers.ChoiceField(choices=MAGNIFICATIONS, required=False, allow_null=True)

    class Meta:
        model = Case
        fields = [
            "case_code", "name", "description", "test_type", "sample_date", "sample_collected_at",
            "magnification", "stain_type",
        ]

    def validate_description(self, value):
        return anonymize_text(value)

    def validate(self, attrs):
        code = attrs.get("case_code", attrs.get("name"))
        if code is None:
            raise serializers.ValidationError({"name": ["Mã mẫu là bắt buộc."]})
        if Case.objects.filter(Q(case_code=code) | Q(name=code)).exists():
            raise serializers.ValidationError({"case_code": ["Mã hồ sơ đã tồn tại."]})
        attrs["case_code"] = code
        attrs["name"] = code
        return attrs


class CaseUpdateSerializer(serializers.ModelSerializer):
    """PATCH /cases/{id} (FR-08): metadata mẫu; không cho đổi mã mẫu, trạng thái hay cờ khóa."""

    magnification = serializers.ChoiceField(choices=MAGNIFICATIONS, required=False, allow_null=True)

    class Meta:
        model = Case
        fields = ["description", "magnification", "stain_type", "expected_result", "test_type", "sample_date"]

    def validate_description(self, value):
        return anonymize_text(value)

    def validate_expected_result(self, value):
        return anonymize_text(value)


class FishImageSerializer(serializers.ModelSerializer):
    case_id = serializers.IntegerField(read_only=True)

    class Meta:
        model = FishImage
        fields = ["id", "case_id", "width", "height", "status", "is_modified", "uploaded_at", "created_at"]


class FishImageUploadSerializer(serializers.Serializer):
    file = serializers.FileField()

    def validate_file(self, value):
        if Path(value.name).suffix.lower() not in {".png", ".tif", ".tiff"}:
            raise UnsupportedFileType("Chỉ chấp nhận ảnh .png, .tif hoặc .tiff.")
        max_size = getattr(settings, "FISH_IMAGE_MAX_SIZE", 200 * 1024 * 1024)
        if value.size > max_size:
            raise PayloadTooLarge(f"Kích thước ảnh vượt quá giới hạn {max_size} byte.")
        return value


# PATCH /cases/{id}/status: chỉ còn 'pending'. 'completed' chỉ được đặt khi chuyên gia khóa kết quả (POST /cases/{id}/lock).
class CaseStatusSerializer(serializers.Serializer):
    status = serializers.ChoiceField(
        choices=[Case.Status.PENDING],
        error_messages={"invalid_choice": "Chỉ được đặt 'pending'. Trạng thái 'completed' chỉ được đặt khi chuyên gia khóa kết quả (POST /cases/<id>/lock)."},
    )


class AIAnalysisCellSerializer(serializers.Serializer):
    position = PolygonSerializer()
    is_excluded = serializers.BooleanField(default=False)
    classification = serializers.ChoiceField(
        choices=Cell.Classification.choices, required=False, allow_null=True, default=None
    )


class AIAnalysisSpotSerializer(serializers.Serializer):
    position = PointSerializer()
    color = serializers.ChoiceField(choices=Spot.Color.choices)


class AIResultsSerializer(serializers.Serializer):
    cells = AIAnalysisCellSerializer(many=True, required=False, default=list)
    spots = AIAnalysisSpotSerializer(many=True, required=False, default=list)
    summary = serializers.DictField(required=False, default=dict)

    def validate(self, attrs):
        # Phản hồi chỉ có job_id/rỗng không phải kết quả: tránh xóa dữ liệu cũ bằng kết quả rỗng.
        if "cells" not in self.initial_data and "spots" not in self.initial_data:
            raise serializers.ValidationError("Phản hồi AI thiếu cells/spots.")
        return attrs


class CellSerializer(serializers.ModelSerializer):
    image_id = serializers.IntegerField(read_only=True)
    spot_count = serializers.SerializerMethodField()

    class Meta:
        model = Cell
        fields = ["id", "image_id", "position", "is_manual", "is_excluded", "classification", "spot_count"]

    def get_spot_count(self, obj):
        count = getattr(obj, "spot_count", None)  
        return count if count is not None else obj.spots.count()


class SpotSerializer(serializers.ModelSerializer):
    image_id = serializers.IntegerField(read_only=True)
    cell_id = serializers.IntegerField(read_only=True)

    class Meta:
        model = Spot
        fields = ["id", "image_id", "cell_id", "position", "color", "is_manual"]


class ReportSerializer(serializers.ModelSerializer):
    case_id = serializers.IntegerField(read_only=True)

    class Meta:
        model = Report
        fields = ["id", "case_id", "format", "path", "is_draft", "created_at"]


# ---------- Ghi ----------
class SpotCreateSerializer(serializers.Serializer):
    position = PointSerializer()
    color = serializers.ChoiceField(choices=Spot.Color.choices)

    def validate_position(self, value):
        check_in_image(self.context["image"], value)
        return value


class CellUpdateSerializer(serializers.Serializer):
    position = PolygonSerializer()


class AnnotationCellSerializer(serializers.Serializer):
    id = serializers.IntegerField(required=False, allow_null=True)
    position = PolygonSerializer()
    is_excluded = serializers.BooleanField(default=False)
    is_manual = serializers.BooleanField(default=False)


class AnnotationSpotSerializer(serializers.Serializer):
    id = serializers.IntegerField(required=False, allow_null=True)
    cell_id = serializers.IntegerField(required=False, allow_null=True)  
    position = PointSerializer()
    color = serializers.ChoiceField(choices=Spot.Color.choices)
    is_manual = serializers.BooleanField(default=False)


class AnnotationsSerializer(serializers.Serializer):
    MAX_ITEMS = 20000
    cells = AnnotationCellSerializer(many=True)
    spots = AnnotationSpotSerializer(many=True)

    def validate_cells(self, value):
        if len(value) > self.MAX_ITEMS:
            raise serializers.ValidationError("Quá nhiều tế bào.")
        return value

    def validate_spots(self, value):
        if len(value) > self.MAX_ITEMS:
            raise serializers.ValidationError("Quá nhiều đốm.")
        return value


class ClassificationRuleSerializer(serializers.ModelSerializer):
    class Meta:
        model = ClassificationRule
        fields = ["channel", "normal_spot_count", "abnormal_min_spot_count"]

    def validate(self, attrs):
        normal = attrs.get("normal_spot_count", getattr(self.instance, "normal_spot_count", 2))
        abnormal = attrs.get("abnormal_min_spot_count", getattr(self.instance, "abnormal_min_spot_count", 3))
        if abnormal <= normal:
            raise serializers.ValidationError(
                {"abnormal_min_spot_count": ["Ngưỡng đột biến phải lớn hơn số đốm của tế bào bình thường."]}
            )
        return attrs


class ReportCreateSerializer(serializers.Serializer):
    conclusion = serializers.CharField(required=False, allow_blank=True, max_length=5000, default="")

    def validate_conclusion(self, value):
        return anonymize_text(value)
