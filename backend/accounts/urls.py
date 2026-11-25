from django.urls import re_path
from rest_framework_simplejwt.views import TokenRefreshView
from .views import (
    LoginView,
    LogoutView,
    ChangePasswordView,
    CurrentUserView
)

# Module 1: Xác thực & Tài khoản (STT 1 - 4)
urlpatterns = [
    re_path(r'^login/?$', LoginView.as_view(), name='auth_login'),                   # STT 1
    re_path(r'^logout/?$', LogoutView.as_view(), name='auth_logout'),               # STT 2
    re_path(r'^change-password/?$', ChangePasswordView.as_view(), name='auth_change_password'), # STT 3
    re_path(r'^me/?$', CurrentUserView.as_view(), name='auth_current_user'),         # STT 4
    re_path(r'^refresh/?$', TokenRefreshView.as_view(), name='auth_token_refresh'), # JWT Token refresh
]
