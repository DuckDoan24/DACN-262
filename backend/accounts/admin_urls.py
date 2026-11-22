from django.urls import re_path
from .views import (
    AdminUserListCreateView,
    AdminUserDetailView,
    AdminUserStatusView,
    AdminAuditLogView
)

# Module 2: Quản trị hệ thống (STT 5 - 10)
urlpatterns = [
    re_path(r'^users/?$', AdminUserListCreateView.as_view(), name='admin_users_list_create'),    # STT 5, 6
    re_path(r'^users/(?P<pk>\d+)/?$', AdminUserDetailView.as_view(), name='admin_user_detail'),     # STT 7, 8
    re_path(r'^users/(?P<pk>\d+)/status/?$', AdminUserStatusView.as_view(), name='admin_user_status'), # STT 9
    re_path(r'^audit-logs/?$', AdminAuditLogView.as_view(), name='admin_audit_logs'),           # STT 10
]
