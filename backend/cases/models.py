from pathlib import Path

from django.conf import settings
from django.db import models
from django.core.validators import FileExtensionValidator
from django.utils import timezone


class Case(models.Model):
    class Status(models.TextChoices):
        # Trạng thái ca chỉ phản ánh việc chuyên gia đã xác nhận (khóa) kết quả hay chưa.
        # Tiến độ phân tích AI nằm ở FishImage.status, không làm đổi trạng thái ca.
        PENDING = "pending", "Chờ xử lý"
        COMPLETED = "completed", "Đã hoàn thành"  # = chuyên gia đã xác nhận và khóa kết quả

    name = models.CharField(max_length=150, unique=True)  # mã mẫu
    case_code = models.CharField(max_length=150, unique=True)
    description = models.TextField(null=True, blank=True)
    test_type = models.CharField(max_length=100, blank=True, default="")  
    sample_date = models.DateField(null=True, blank=True) 
    sample_collected_at = models.DateTimeField(null=True, blank=True)
    magnification = models.CharField(max_length=10, null=True, blank=True)  
    stain_type = models.CharField(max_length=100, null=True, blank=True)  
    status = models.CharField(max_length=30, choices=Status.choices, default=Status.PENDING)
    is_locked = models.BooleanField(default=False)
    result = models.CharField(max_length=100, null=True, blank=True)
    expected_result = models.CharField(max_length=100, null=True, blank=True)
    updated_at = models.DateTimeField(default=timezone.now)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="created_cases")
    created_at = models.DateTimeField(auto_now_add=True)
    verified_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="verified_cases"
    )
    verified_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "cases"

    def save(self, *args, **kwargs):
        self.updated_at = timezone.now()
        if not self.case_code and self.name:
            self.case_code = self.name
        if not self.name and self.case_code:
            self.name = self.case_code
        if self.is_locked or self.status == self.Status.COMPLETED:  # completed <=> is_locked
            self.is_locked = True
            self.status = self.Status.COMPLETED
        update_fields = kwargs.get("update_fields")
        if update_fields is not None:
            update_fields = set(update_fields)
            update_fields.add("updated_at")
            if {"status", "is_locked"} & update_fields:
                update_fields.update({"status", "is_locked"})
            if "name" in update_fields and not self.case_code:
                update_fields.add("case_code")
            kwargs["update_fields"] = update_fields
        super().save(*args, **kwargs)


class FishImage(models.Model):
    class Status(models.TextChoices):
        UPLOADED = "uploaded", "Đã tải lên"
        ANALYZING = "analyzing", "Đang phân tích"
        ANALYZED = "analyzed", "Đã phân tích"
        FAILED = "failed", "Lỗi"

    case = models.ForeignKey(Case, on_delete=models.CASCADE, related_name="images")
    original_file = models.FileField(
        upload_to="fish_images/%Y/%m/",
        blank=True,
        validators=[FileExtensionValidator(allowed_extensions=["png", "tif", "tiff"])],
    )
    # Tên tệp gốc người dùng tải lên (chỉ để hiển thị). Tệp lưu trên đĩa dùng tên ngẫu nhiên.
    name = models.CharField(max_length=255, blank=True, default="")
    image_path = models.CharField(max_length=500, blank=True, default="")
    width = models.IntegerField(default=0)
    height = models.IntegerField(default=0)
    status = models.CharField(max_length=30, choices=Status.choices, default=Status.UPLOADED)
    is_modified = models.BooleanField(default=False)
    analysis_result = models.JSONField(default=dict, blank=True)
    uploaded_at = models.DateTimeField(default=timezone.now, editable=False)
    created_at = models.DateTimeField(auto_now_add=True)

    @property
    def display_name(self) -> str:
        """Tên hiển thị: tên tệp gốc; ảnh cũ chưa có tên thì dùng tên tệp đang lưu."""
        if self.name:
            return self.name
        if self.original_file:
            return Path(self.original_file.name).name
        return f"image-{self.pk}"

    class Meta:
        db_table = "fish_images"  


class Cell(models.Model):
    class Classification(models.TextChoices):
        NORMAL = "normal", "Bình thường"
        ABNORMAL = "abnormal", "Đột biến"

    image = models.ForeignKey(FishImage, on_delete=models.CASCADE, related_name="cells")
    # {"type": "polygon", "points": [{"x": 1.0, "y": 2.0}, ...]}  
    position = models.JSONField()
    # Số thứ tự của nhân TRONG ẢNH (1, 2, 3...), đặt lại từ 1 cho mỗi ảnh; ổn định khi thêm/xóa nhân khác.
    index = models.PositiveIntegerField(default=0)
    is_manual = models.BooleanField(default=False)
    is_excluded = models.BooleanField(default=False)  
    classification = models.CharField(  
        max_length=20, choices=Classification.choices, null=True, blank=True
    )

    class Meta:
        db_table = "cells"


class Spot(models.Model):
    class Color(models.TextChoices):
        GREEN = "green", "Xanh"
        RED = "red", "Đỏ"

    image = models.ForeignKey(FishImage, on_delete=models.CASCADE, related_name="spots")
    cell = models.ForeignKey(Cell, null=True, blank=True, on_delete=models.SET_NULL, related_name="spots")
    position = models.JSONField()  # {"x": 1.0, "y": 2.0}
    is_manual = models.BooleanField(default=False)
    color = models.CharField(max_length=20, choices=Color.choices)

    class Meta:
        db_table = "spots"
        indexes = [models.Index(fields=["image", "cell"])]


class ClassificationRule(models.Model):  
    case = models.OneToOneField(Case, on_delete=models.CASCADE, related_name="classification_rule")
    channel = models.CharField(max_length=20, choices=Spot.Color.choices, default=Spot.Color.GREEN)
    normal_spot_count = models.PositiveSmallIntegerField(default=2)
    abnormal_min_spot_count = models.PositiveSmallIntegerField(default=3)

    class Meta:
        db_table = "classification_rules"


class AnnotationDraft(models.Model):  
    image = models.OneToOneField(FishImage, on_delete=models.CASCADE, related_name="draft")
    payload = models.JSONField()
    saved_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL)
    saved_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "annotation_drafts"


class Report(models.Model):
    case = models.ForeignKey(Case, on_delete=models.CASCADE, related_name="reports")
    format = models.CharField(max_length=20, default="pdf")
    path = models.CharField(max_length=500)  # tương đối so với STORAGE_ROOT
    is_draft = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "reports"
        ordering = ["-created_at", "-id"]


class AuditLog(models.Model):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="audit_logs")
    action = models.CharField(max_length=255)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "audit_logs"
