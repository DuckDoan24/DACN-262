from django.conf import settings
from django.conf.urls.static import static
from django.contrib import admin
from django.http import JsonResponse
from django.urls import include, path


def api_root(_request):
    return JsonResponse(
        {
            "service": "FISH Cytogenetics CDSS API",
            "status": "ok",
            "api_base": "/api/v1/",
            "admin_panel": "/admin-panel/",
        }
    )


urlpatterns = [
    path("", api_root, name="api-root"),
    path("admin-panel/", admin.site.urls),

    # Module 1: Xác thực & Tài khoản (STT 1 - 4)
    path("api/v1/auth/", include("accounts.urls")),

    # Module 2: Quản trị hệ thống (STT 5 - 10)
    path("api/v1/admin/", include("accounts.admin_urls")),

    # Module 5 & 6: Canvas ảnh FISH và Báo cáo (STT 23 - 39)
    path("api/v1/", include("cases.urls")),
]

if settings.DEBUG:
    urlpatterns += static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)

admin.site.site_header = "FISH CYTOGENETICS CDSS - QUẢN TRỊ HỆ THỐNG"
admin.site.site_title = "Quản Trị FISH CDSS"
admin.site.index_title = "Trung Tâm Quản Trị Hệ Thống"
