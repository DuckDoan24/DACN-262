import math

from rest_framework import serializers

from .models import Case, Cell, ClassificationRule, FishImage, Report, Spot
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
    class Meta:
        model = Case
        fields = [
            "id", "name", "description", "test_type", "sample_date", "magnification", "stain_type",
            "status", "result", "expected_result", "created_by", "created_at", "verified_by", "verified_at",
        ]


class FishImageSerializer(serializers.ModelSerializer):
    case_id = serializers.IntegerField(read_only=True)

    class Meta:
        model = FishImage
        fields = ["id", "case_id", "image_path", "width", "height", "status", "is_modified", "created_at"]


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
