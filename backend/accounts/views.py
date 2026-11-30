from django.db.models import Q
from rest_framework import generics, permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.views import TokenObtainPairView
from rest_framework_simplejwt.tokens import RefreshToken

from .models import User
from .permissions import IsAdminUserRole
from .serializers import (
    CustomTokenObtainPairSerializer,
    UserSerializer,
    UserCreateSerializer,
    UserUpdateSerializer,
    ChangePasswordSerializer
)

try:
    from cases.models import AuditLog
except ImportError:
    AuditLog = None


def _parse_int(value, default, minimum=1, maximum=100):
    try:
        parsed = int(value)
    except (TypeError, ValueError):
        return default
    return max(minimum, min(parsed, maximum))


def _write_audit(user, action: str):
    if not AuditLog:
        return
    AuditLog.objects.create(
        user=user if getattr(user, 'is_authenticated', False) else None,
        action=action[:255],
    )


# =============================================================================
# MODULE 1: XÁC THỰC & TÀI KHOẢN (STT 1 - 4)
# =============================================================================

class LoginView(TokenObtainPairView):
    """
    STT 1: POST /api/v1/auth/login
    Đăng nhập bằng email/mật khẩu, trả token JWT và thông tin vai trò.
    """
    serializer_class = CustomTokenObtainPairSerializer


class LogoutView(APIView):
    """
    STT 2: POST /api/v1/auth/logout
    Hủy phiên làm việc hiện tại (hỗ trợ JWT Blacklist trên server).
    """
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        try:
            refresh_token = request.data.get('refresh')
            if refresh_token:
                token = RefreshToken(refresh_token)
                token.blacklist()
            return Response(status=status.HTTP_204_NO_CONTENT)
        except Exception:
            return Response(status=status.HTTP_204_NO_CONTENT)


class ChangePasswordView(APIView):
    """
    STT 3: POST /api/v1/auth/change-password
    Đổi mật khẩu sau khi xác nhận mật khẩu hiện tại.
    """
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        req_data = request.data.copy() if hasattr(request.data, 'copy') else dict(request.data)
        if 'new_password_confirmation' not in req_data:
            alt_confirm = req_data.get('confirm_password') or req_data.get('new_password_confirm')
            if alt_confirm:
                req_data['new_password_confirmation'] = alt_confirm

        serializer = ChangePasswordSerializer(data=req_data)
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

        user = request.user
        current_password = serializer.validated_data['current_password']
        new_password = serializer.validated_data['new_password']

        if not user.check_password(current_password):
            return Response(
                {'current_password': ['Mật khẩu hiện tại không chính xác.']},
                status=status.HTTP_400_BAD_REQUEST
            )

        user.set_password(new_password)
        user.save()
        _write_audit(user, f"Đổi mật khẩu tài khoản: {user.email}")
        return Response({'message': 'Đổi mật khẩu thành công!'}, status=status.HTTP_200_OK)


class CurrentUserView(APIView):
    """
    STT 4: GET /api/v1/auth/me
    Lấy thông tin và vai trò người dùng hiện tại (phân quyền UI).
    Hỗ trợ PATCH /api/v1/auth/me để cập nhật thông tin cá nhân.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        serializer = UserSerializer(request.user)
        return Response(serializer.data, status=status.HTTP_200_OK)

    def patch(self, request):
        serializer = UserSerializer(request.user, data=request.data, partial=True)
        if serializer.is_valid():
            serializer.save()
            return Response(serializer.data, status=status.HTTP_200_OK)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)


# =============================================================================
# MODULE 2: QUẢN TRỊ HỆ THỐNG (STT 5 - 10)
# =============================================================================

class AdminUserListCreateView(generics.ListCreateAPIView):
    """
    STT 5: GET /api/v1/admin/users - Danh sách tài khoản (tìm kiếm, lọc role/trạng thái, phân trang)
    STT 6: POST /api/v1/admin/users - Tạo tài khoản mới và thiết lập vai trò ban đầu
    """
    permission_classes = [IsAdminUserRole]
    queryset = User.objects.all().order_by('-date_joined')

    def get_serializer_class(self):
        if self.request.method == 'POST':
            return UserCreateSerializer
        return UserSerializer

    def get_queryset(self):
        qs = super().get_queryset()
        query = self.request.query_params.get('q', '').strip()
        role = self.request.query_params.get('role', '').strip()
        is_active = self.request.query_params.get('is_active')

        if query:
            qs = qs.filter(
                Q(username__icontains=query) |
                Q(email__icontains=query) |
                Q(first_name__icontains=query) |
                Q(last_name__icontains=query) |
                Q(phone__icontains=query)
            )

        if role:
            qs = qs.filter(role=role)

        if is_active is not None and is_active != '':
            active_bool = is_active.lower() in ['true', '1', 'yes']
            qs = qs.filter(is_active=active_bool)

        return qs

    def list(self, request, *args, **kwargs):
        queryset = self.filter_queryset(self.get_queryset())

        per_page = _parse_int(
            request.query_params.get('per_page') or request.query_params.get('page_size'),
            default=10,
        )
        self.paginator.page_size = per_page

        page = self.paginate_queryset(queryset)
        if page is not None:
            serializer = self.get_serializer(page, many=True)
            return Response({
                'count': self.paginator.page.paginator.count,
                'data': serializer.data,
                'meta': {
                    'page': self.paginator.page.number,
                    'per_page': per_page,
                    'total': self.paginator.page.paginator.count,
                    'total_pages': self.paginator.page.paginator.num_pages
                }
            })

        serializer = self.get_serializer(queryset, many=True)
        return Response({
            'count': queryset.count(),
            'data': serializer.data,
            'meta': {'page': 1, 'per_page': queryset.count(), 'total': queryset.count(), 'total_pages': 1}
        })

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = serializer.save()
        _write_audit(request.user, f"Tạo tài khoản mới: {user.email} ({user.role})")
        return Response(UserSerializer(user).data, status=status.HTTP_201_CREATED)


class AdminUserDetailView(generics.RetrieveUpdateAPIView):
    """
    STT 7: GET /api/v1/admin/users/{id} - Chi tiết một tài khoản
    STT 8: PUT /api/v1/admin/users/{id} - Cập nhật thông tin và vai trò tài khoản
    """
    permission_classes = [IsAdminUserRole]
    queryset = User.objects.all()

    def get_serializer_class(self):
        if self.request.method in ['PUT', 'PATCH']:
            return UserUpdateSerializer
        return UserSerializer

    def update(self, request, *args, **kwargs):
        partial = kwargs.pop('partial', False) or request.method == 'PATCH'
        instance = self.get_object()
        serializer = self.get_serializer(instance, data=request.data, partial=partial)
        serializer.is_valid(raise_exception=True)
        self.perform_update(serializer)
        _write_audit(request.user, f"Cập nhật tài khoản: {instance.email} ({instance.role})")
        return Response(UserSerializer(instance).data, status=status.HTTP_200_OK)


class AdminUserStatusView(APIView):
    """
    STT 9: PATCH /api/v1/admin/users/{id}/status
    Khóa/mở khóa tài khoản (Active/Inactive).
    """
    permission_classes = [IsAdminUserRole]

    def patch(self, request, pk=None):
        try:
            user = User.objects.get(pk=pk)
        except User.DoesNotExist:
            return Response({'error': 'Không tìm thấy tài khoản người dùng.'}, status=status.HTTP_404_NOT_FOUND)

        if user.id == request.user.id:
            return Response(
                {'error': 'Không thể tự khóa tài khoản của chính mình để tránh mất quyền quản trị.'},
                status=status.HTTP_400_BAD_REQUEST
            )

        is_active = request.data.get('is_active')
        if is_active is None:
            user.is_active = not user.is_active
        else:
            user.is_active = bool(is_active)

        user.save()
        verb = "Mở khóa" if user.is_active else "Khóa"
        _write_audit(request.user, f"{verb} tài khoản: {user.email}")
        return Response(UserSerializer(user).data, status=status.HTTP_200_OK)


class AdminAuditLogView(APIView):
    """
    STT 10: GET /api/v1/admin/audit-logs
    Nhật ký hoạt động hệ thống (lọc theo thời gian, loại sự kiện, user).
    """
    permission_classes = [IsAdminUserRole]

    def get(self, request):
        if not AuditLog:
            return Response({'count': 0, 'data': [], 'meta': {'page': 1, 'per_page': 10, 'total': 0, 'total_pages': 1}})

        qs = AuditLog.objects.select_related('user').order_by('-created_at')

        user_id = request.query_params.get('user_id')
        action = request.query_params.get('action')
        from_date = request.query_params.get('from')
        to_date = request.query_params.get('to')

        if user_id:
            qs = qs.filter(user_id=user_id)
        if action:
            qs = qs.filter(action__icontains=action)
        if from_date:
            qs = qs.filter(created_at__gte=from_date)
        if to_date:
            qs = qs.filter(created_at__lte=to_date)

        page = _parse_int(request.query_params.get('page'), default=1, minimum=1, maximum=10000)
        per_page = _parse_int(
            request.query_params.get('per_page') or request.query_params.get('page_size'),
            default=15,
            minimum=1,
            maximum=100,
        )

        total_count = qs.count()
        total_pages = max(1, (total_count + per_page - 1) // per_page)
        start = (page - 1) * per_page
        end = start + per_page
        logs = qs[start:end]

        data = []
        for l in logs:
            data.append({
                'id': l.id,
                'created_at': l.created_at.isoformat(),
                'user_id': l.user_id,
                'user_name': l.user.full_name if l.user else 'Hệ thống',
                'action': l.action,
            })

        return Response({
            'count': total_count,
            'data': data,
            'meta': {
                'page': page,
                'per_page': per_page,
                'total': total_count,
                'total_pages': total_pages,
            }
        }, status=status.HTTP_200_OK)
