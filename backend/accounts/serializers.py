from rest_framework import serializers
from rest_framework_simplejwt.serializers import TokenObtainPairSerializer
from rest_framework.exceptions import AuthenticationFailed, PermissionDenied
from .models import User, UserRole


class CustomTokenObtainPairSerializer(TokenObtainPairSerializer):
    """
    STT 1: Serializer đăng nhập bằng email (hoặc username) và password.
    Trả JWT token kèm thông tin người dùng và vai trò.
    """
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.fields['email'] = serializers.CharField(required=False)
        self.fields['username'] = serializers.CharField(required=False)
        self.fields['password'] = serializers.CharField(write_only=True)

    def validate(self, attrs):
        email_or_user = attrs.get('email') or attrs.get('username')
        password = attrs.get('password')

        if not email_or_user or not password:
            raise serializers.ValidationError({"detail": "Vui lòng nhập đầy đủ email và mật khẩu."})

        user = User.objects.filter(email__iexact=email_or_user).first()
        if not user:
            user = User.objects.filter(username__iexact=email_or_user).first()

        # Cùng một thông báo cho "không có tài khoản" và "sai mật khẩu" để không lộ email nào tồn tại.
        if not user or not user.check_password(password):
            raise AuthenticationFailed("Email hoặc mật khẩu không chính xác.")

        if not user.is_active:
            raise PermissionDenied("Tài khoản của bạn đã bị vô hiệu hóa hoặc khóa.")

        refresh = self.get_token(user)
        access_token = str(refresh.access_token)

        return {
            'token': access_token,
            'access': access_token,
            'refresh': str(refresh),
            'user': {
                'id': user.id,
                'name': user.full_name,
                'email': user.email,
                'role': user.role,
                'role_display': user.get_role_display(),
                'is_active': user.is_active
            }
        }


class UserSerializer(serializers.ModelSerializer):
    """
    Serializer hiển thị chi tiết thông tin người dùng.
    """
    name = serializers.CharField(source='full_name', read_only=True)
    role_display = serializers.CharField(source='get_role_display', read_only=True)

    class Meta:
        model = User
        fields = [
            'id', 'username', 'email', 'name', 'first_name', 'last_name',
            'role', 'role_display', 'phone', 'is_active', 'date_joined', 'last_login'
        ]
        read_only_fields = ['id', 'date_joined', 'last_login']


class UserCreateSerializer(serializers.ModelSerializer):
    """
    STT 6: Serializer tạo tài khoản mới (POST /admin/users).
    """
    username = serializers.CharField(required=False)
    name = serializers.CharField(required=False, write_only=True)
    password = serializers.CharField(write_only=True, min_length=6)

    class Meta:
        model = User
        fields = ['id', 'username', 'email', 'name', 'password', 'role', 'phone']
        read_only_fields = ['id']

    def validate_email(self, value):
        if User.objects.filter(email__iexact=value).exists():
            raise serializers.ValidationError("Địa chỉ email này đã được sử dụng.")
        return value

    def create(self, validated_data):
        name = validated_data.pop('name', '').strip()
        password = validated_data.pop('password')
        email = validated_data.get('email', '')

        username = validated_data.get('username')
        if not username:
            base_user = email.split('@')[0] if email else 'user'
            unique_user = base_user
            idx = 1
            while User.objects.filter(username=unique_user).exists():
                unique_user = f"{base_user}_{idx}"
                idx += 1
            validated_data['username'] = unique_user

        if name:
            parts = name.split()
            validated_data['first_name'] = parts[0]
            validated_data['last_name'] = ' '.join(parts[1:]) if len(parts) > 1 else ''

        user = User.objects.create_user(password=password, **validated_data)
        return user


class UserUpdateSerializer(serializers.ModelSerializer):
    """
    STT 8: Serializer cập nhật thông tin tài khoản (PUT/PATCH /admin/users/{id}). Trạng thái Active/Inactive chỉ đổi qua /status.
    """
    name = serializers.CharField(required=False)
    # Đặt lại mật khẩu (tùy chọn): bỏ trống hoặc "" = giữ nguyên mật khẩu hiện tại.
    password = serializers.CharField(write_only=True, required=False, allow_blank=True, min_length=6, trim_whitespace=False)

    class Meta:
        model = User
        fields = ['name', 'email', 'role', 'phone', 'password']

    def validate_email(self, value):
        if User.objects.filter(email__iexact=value).exclude(pk=self.instance.pk).exists():
            raise serializers.ValidationError("Địa chỉ email này đã được sử dụng.")
        return value

    def update(self, instance, validated_data):
        name = validated_data.pop('name', None)
        password = validated_data.pop('password', '')
        if name is not None:
            parts = name.strip().split()
            instance.first_name = parts[0] if parts else ''
            instance.last_name = ' '.join(parts[1:]) if len(parts) > 1 else ''
        if password:
            instance.set_password(password)  # băm mật khẩu; super().update() sẽ lưu. Không bao giờ lưu/trả về bản rõ
        return super().update(instance, validated_data)


class ChangePasswordSerializer(serializers.Serializer):
    """
    STT 3: Serializer đổi mật khẩu (POST /auth/change-password).
    """
    current_password = serializers.CharField(required=True)
    new_password = serializers.CharField(required=True, min_length=6)
    new_password_confirmation = serializers.CharField(required=True)

    def validate(self, data):
        if data['new_password'] != data['new_password_confirmation']:
            raise serializers.ValidationError({"new_password_confirmation": "Mật khẩu xác nhận không khớp."})
        if data['new_password'] == data['current_password']:
            raise serializers.ValidationError({"new_password": "Mật khẩu mới không được trùng với mật khẩu hiện tại."})
        return data
