from django.contrib.auth.models import AbstractUser
from django.db import models


class UserRole(models.TextChoices):
    ADMIN = 'AD', 'Quản trị viên (admin)'
    DOCTOR = 'CG', 'Chuyên gia y tế (doctor)'
    TECHNICIAN = 'KTV', 'Kỹ thuật viên phòng xét nghiệm (technician)'


class User(AbstractUser):
    email = models.EmailField(unique=True, verbose_name="Địa chỉ Email")
    role = models.CharField(
        max_length=20,
        choices=UserRole.choices,
        default=UserRole.TECHNICIAN,
        verbose_name="Vai trò"
    )
    phone = models.CharField(max_length=20, blank=True, null=True, verbose_name="Số điện thoại")

    class Meta:
        db_table = 'users'
        verbose_name = 'Người dùng'
        verbose_name_plural = 'Danh sách người dùng'

    @property
    def full_name(self):
        name = f"{self.first_name} {self.last_name}".strip()
        return name if name else self.username

    def __str__(self):
        return f"{self.email} ({self.get_role_display()})"
