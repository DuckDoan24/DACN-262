from rest_framework.permissions import BasePermission

TECHNICIAN, DOCTOR, ADMIN = "technician", "doctor", "admin"

ROLE_ALIASES = {
    "technician": ["technician", "KTV"],
    "doctor": ["doctor", "CG"],
    "admin": ["admin", "AD"],
    "KTV": ["technician", "KTV"],
    "CG": ["doctor", "CG"],
    "AD": ["admin", "AD"],
}


def role_required(*roles):
    allowed_roles = set()
    for r in roles:
        if isinstance(r, (list, tuple, set)):
            for sub_r in r:
                allowed_roles.update(ROLE_ALIASES.get(sub_r, [sub_r]))
        else:
            allowed_roles.update(ROLE_ALIASES.get(r, [r]))

    class _RolePermission(BasePermission):
        def has_permission(self, request, view):
            user = request.user
            if not (user and user.is_authenticated):
                return False
            user_role = getattr(user, "role", None)
            return user_role in allowed_roles

    _RolePermission.__name__ = "Role_" + "_".join(str(r) for r in roles)
    return _RolePermission


IsDoctor = role_required(DOCTOR)
IsTechnicianOrDoctor = role_required(TECHNICIAN, DOCTOR)
AllRole = role_required(TECHNICIAN, DOCTOR, ADMIN)


class MethodPermissionsMixin:
    """Cho phép khai báo quyền riêng theo HTTP method:
    permissions_by_method = {"GET": [IsTechnicianOrDoctor], "PUT": [IsDoctor]}"""

    permissions_by_method: dict = {}

    def get_permissions(self):
        classes = self.permissions_by_method.get(self.request.method, self.permission_classes)
        return [cls() for cls in classes]


IsTechnician = role_required(TECHNICIAN)
IsAdmin = role_required(ADMIN)
