from django.db.models import Q
from django.utils import timezone
from rest_framework import generics, permissions, status
from rest_framework.exceptions import AuthenticationFailed, NotFound, PermissionDenied, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.tokens import RefreshToken
from rest_framework_simplejwt.views import TokenObtainPairView

from cases.audit import log
from cases.models import AuditLog
from config.pagination import paginate

from .models import User
from .permissions import IsAdminUserRole
from .serializers import (
    ChangePasswordSerializer,
    CustomTokenObtainPairSerializer,
    UserCreateSerializer,
    UserSerializer,
    UserUpdateSerializer,
)


# =============================================================================
# MODULE 1: XÁC THỰC & TÀI KHOẢN (STT 1 - 4)
# =============================================================================

class LoginView(TokenObtainPairView):
    """STT 1: POST /api/v1/auth/login. 401 sai thông tin, 403 tài khoản bị khóa, 422 thiếu dữ liệu."""
    serializer_class = CustomTokenObtainPairSerializer

    def post(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        identity = str(request.data.get("email") or request.data.get("username") or "")[:100]
        try:
            serializer.is_valid(raise_exception=True)
        except (AuthenticationFailed, PermissionDenied):
            log(None, f"auth.login_failed identity={identity}")
            raise
        data = serializer.validated_data
        user = User.objects.get(pk=data["user"]["id"])
        User.objects.filter(pk=user.pk).update(last_login=timezone.now())
        log(user, "auth.login")
        return Response(data, status=status.HTTP_200_OK)


class LogoutView(APIView):
    """STT 2: POST /api/v1/auth/logout. Gửi kèm `refresh` để vô hiệu hóa refresh token (blacklist)."""
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        refresh_token = request.data.get("refresh")
        if refresh_token:
            try:
                RefreshToken(refresh_token).blacklist()
            except Exception:  # token sai/hết hạn: coi như phiên đã kết thúc
                pass
        log(request.user, "auth.logout")
        return Response(status=status.HTTP_204_NO_CONTENT)


class ChangePasswordView(APIView):
    """STT 3: POST /api/v1/auth/change-password. 422 nếu mật khẩu hiện tại sai hoặc xác nhận không khớp."""
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        data = request.data.copy() if hasattr(request.data, "copy") else dict(request.data)
        if "new_password_confirmation" not in data:
            alt = data.get("confirm_password") or data.get("new_password_confirm")
            if alt:
                data["new_password_confirmation"] = alt

        serializer = ChangePasswordSerializer(data=data)
        serializer.is_valid(raise_exception=True)

        user = request.user
        if not user.check_password(serializer.validated_data["current_password"]):
            raise ValidationError({"current_password": ["Mật khẩu hiện tại không chính xác."]})

        user.set_password(serializer.validated_data["new_password"])
        user.save()
        log(user, "auth.change_password")
        return Response({"message": "Đổi mật khẩu thành công!"}, status=status.HTTP_200_OK)


class CurrentUserView(APIView):
    """STT 4: GET /api/v1/auth/me. PATCH chỉ cho sửa tên/SĐT, không cho tự đổi role hay trạng thái."""
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        return Response(UserSerializer(request.user).data)

    def patch(self, request):
        allowed = {k: v for k, v in request.data.items() if k in ("first_name", "last_name", "phone")}
        serializer = UserSerializer(request.user, data=allowed, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        log(request.user, "auth.update_profile")
        return Response(serializer.data)


# =============================================================================
# MODULE 2: QUẢN TRỊ HỆ THỐNG (STT 5 - 10)
# =============================================================================

def _parse_bool(value):
    if isinstance(value, bool):
        return value
    if isinstance(value, str) and value.strip().lower() in ("true", "1", "yes"):
        return True
    if isinstance(value, str) and value.strip().lower() in ("false", "0", "no"):
        return False
    raise ValidationError({"is_active": ["Phải là true hoặc false."]})


def _revoke_refresh_tokens(user):
    """Vô hiệu hóa mọi refresh token của user (access token còn hiệu lực tới khi hết hạn, mặc định 60 phút)."""
    from rest_framework_simplejwt.token_blacklist.models import BlacklistedToken, OutstandingToken

    for token in OutstandingToken.objects.filter(user=user):
        BlacklistedToken.objects.get_or_create(token=token)


class AdminUserListCreateView(generics.ListCreateAPIView):
    """STT 5: GET /admin/users | STT 6: POST /admin/users"""
    permission_classes = [IsAdminUserRole]
    queryset = User.objects.all().order_by("-date_joined")

    def get_serializer_class(self):
        return UserCreateSerializer if self.request.method == "POST" else UserSerializer

    def get_queryset(self):
        qs = super().get_queryset()
        params = self.request.query_params
        query = params.get("q", "").strip()
        role = params.get("role", "").strip()
        is_active = params.get("is_active")
        if query:
            qs = qs.filter(
                Q(username__icontains=query) | Q(email__icontains=query) | Q(first_name__icontains=query)
                | Q(last_name__icontains=query) | Q(phone__icontains=query)
            )
        if role:
            qs = qs.filter(role=role)
        if is_active not in (None, ""):
            qs = qs.filter(is_active=_parse_bool(is_active))
        return qs

    def list(self, request, *args, **kwargs):
        return paginate(request, self.get_queryset(), lambda items: UserSerializer(items, many=True).data)

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = serializer.save()
        log(request.user, f"user.create user={user.id} role={user.role}")
        return Response(UserSerializer(user).data, status=status.HTTP_201_CREATED)


class AdminUserDetailView(generics.RetrieveUpdateAPIView):
    """STT 7: GET /admin/users/{id} | STT 8: PUT|PATCH /admin/users/{id} (name, email, role, phone, password tùy chọn)"""
    permission_classes = [IsAdminUserRole]
    queryset = User.objects.all()

    def get_serializer_class(self):
        return UserUpdateSerializer if self.request.method in ("PUT", "PATCH") else UserSerializer

    def update(self, request, *args, **kwargs):
        partial = kwargs.pop("partial", False) or request.method == "PATCH"
        instance = self.get_object()
        old_role = instance.role
        serializer = self.get_serializer(instance, data=request.data, partial=partial)
        serializer.is_valid(raise_exception=True)
        if instance.id == request.user.id and serializer.validated_data.get("role", old_role) != old_role:
            raise ValidationError({"role": ["Không thể tự đổi vai trò của chính mình."]})
        password_changed = bool(serializer.validated_data.get("password"))
        self.perform_update(serializer)
        if password_changed and instance.id != request.user.id:
            _revoke_refresh_tokens(instance)  # đăng xuất các phiên cũ của người bị đổi mật khẩu
        log(request.user, f"user.update user={instance.id}" + (" password_changed" if password_changed else ""))
        return Response(UserSerializer(instance).data)


class AdminUserStatusView(APIView):
    """STT 9: PATCH /admin/users/{id}/status. Nhận `is_active` (bool); bỏ trống thì đảo trạng thái."""
    permission_classes = [IsAdminUserRole]

    def patch(self, request, pk=None):
        try:
            user = User.objects.get(pk=pk)
        except User.DoesNotExist:
            raise NotFound("Không tìm thấy tài khoản người dùng.")

        raw = request.data.get("is_active")
        new_value = (not user.is_active) if raw is None else _parse_bool(raw)
        if user.id == request.user.id and not new_value:
            raise ValidationError({"is_active": ["Không thể tự khóa tài khoản của chính mình."]})

        user.is_active = new_value
        user.save(update_fields=["is_active"])
        log(request.user, f"user.status user={user.id} is_active={new_value}")
        return Response(UserSerializer(user).data)


class AdminAuditLogView(APIView):
    """STT 10: GET /admin/audit-logs?from&to&user_id&action&page&per_page"""
    permission_classes = [IsAdminUserRole]

    def get(self, request):
        from django.utils.dateparse import parse_date, parse_datetime

        params = request.query_params
        qs = AuditLog.objects.select_related("user").order_by("-created_at", "-id")
        if params.get("user_id"):
            if not params["user_id"].isdigit():
                raise ValidationError({"user_id": ["Phải là số nguyên."]})
            qs = qs.filter(user_id=int(params["user_id"]))
        if params.get("action"):
            qs = qs.filter(action__icontains=params["action"])
        for key, lookup in (("from", "created_at__gte"), ("to", "created_at__lte")):
            raw = params.get(key)
            if raw:
                value = parse_datetime(raw) or parse_date(raw)
                if value is None:
                    raise ValidationError({key: ["Định dạng ngày không hợp lệ (YYYY-MM-DD hoặc ISO 8601)."]})
                qs = qs.filter(**{lookup: value})

        def serialize(items):
            return [
                {
                    "id": log_row.id,
                    "created_at": log_row.created_at.isoformat(),
                    "user_id": log_row.user_id,
                    "user_name": log_row.user.full_name if log_row.user else "Hệ thống",
                    "action": log_row.action,
                }
                for log_row in items
            ]

        return paginate(request, qs, serialize, default_per_page=15)
