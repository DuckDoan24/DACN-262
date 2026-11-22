from rest_framework.permissions import BasePermission
from .models import UserRole


class IsAdminUserRole(BasePermission):
    """
    Quyền truy cập dành riêng cho Quản trị viên (AD / admin).
    """
    def has_permission(self, request, view):
        user = request.user
        if not (user and user.is_authenticated):
            return False
        return user.role in [UserRole.ADMIN, 'admin'] or user.is_staff or user.is_superuser


class IsDoctorRole(BasePermission):
    """
    Quyền truy cập dành cho Bác sĩ / Chuyên gia y tế (CG / doctor).
    """
    def has_permission(self, request, view):
        user = request.user
        if not (user and user.is_authenticated):
            return False
        return user.role in [UserRole.DOCTOR, 'doctor']


class IsTechnicianRole(BasePermission):
    """
    Quyền truy cập dành cho Kỹ thuật viên (KTV / technician).
    """
    def has_permission(self, request, view):
        user = request.user
        if not (user and user.is_authenticated):
            return False
        return user.role in [UserRole.TECHNICIAN, 'technician']
