from rest_framework.permissions import BasePermission

TECHNICIAN, DOCTOR = "technician", "doctor"


def role_required(*roles):
    class _RolePermission(BasePermission):
        def has_permission(self, request, view):
            user = request.user
            return bool(user and user.is_authenticated and getattr(user, "role", None) in roles)

    _RolePermission.__name__ = "Role_" + "_".join(roles)
    return _RolePermission


IsDoctor = role_required(DOCTOR)
IsTechnicianOrDoctor = role_required(TECHNICIAN, DOCTOR)


class MethodPermissionsMixin:
    """Cho phép khai báo quyền riêng theo HTTP method:
    permissions_by_method = {"GET": [IsTechnicianOrDoctor], "PUT": [IsDoctor]}"""

    permissions_by_method: dict = {}

    def get_permissions(self):
        classes = self.permissions_by_method.get(self.request.method, self.permission_classes)
        return [cls() for cls in classes]
