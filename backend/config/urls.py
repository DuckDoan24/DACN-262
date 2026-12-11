from django.contrib import admin
from django.urls import include, path

urlpatterns = [
    path("admin-panel/", admin.site.urls),

    # Module 1: Xác thực & Tài khoản (STT 1 - 4)
    path("api/v1/auth/", include("accounts.urls")),

    # Module 2: Quản trị hệ thống (STT 5 - 10)
    path("api/v1/admin/", include("accounts.admin_urls")),

    # Module 3 - 6: Hồ sơ, ảnh, phân tích, Canvas, Báo cáo (STT 11 - 44)
    path("api/v1/", include("cases.urls")),
]

admin.site.site_header = "FISH CYTOGENETICS CDSS - QUẢN TRỊ HỆ THỐNG"
admin.site.site_title = "Quản Trị FISH CDSS"
admin.site.index_title = "Trung Tâm Quản Trị Hệ Thống"
