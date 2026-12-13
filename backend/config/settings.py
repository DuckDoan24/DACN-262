import os
from pathlib import Path
from datetime import timedelta
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent

load_dotenv(BASE_DIR / ".env")

DEBUG = os.environ.get("DJANGO_DEBUG", "0") == "1"
SECRET_KEY = os.environ.get("DJANGO_SECRET_KEY") or ("dev-only-insecure-key" if DEBUG else "")
if not SECRET_KEY:
    from django.core.exceptions import ImproperlyConfigured

    raise ImproperlyConfigured("Thiếu DJANGO_SECRET_KEY (chỉ được bỏ trống khi DJANGO_DEBUG=1).")
ALLOWED_HOSTS = [h.strip() for h in os.environ.get("DJANGO_ALLOWED_HOSTS", "localhost,127.0.0.1").split(",") if h.strip()]

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",

    # Third party
    "rest_framework",
    "rest_framework_simplejwt",
    "rest_framework_simplejwt.token_blacklist",
    "corsheaders",
    "django_filters",

    # Project Apps
    "accounts",
    "cases",
]

MIDDLEWARE = [
    "corsheaders.middleware.CorsMiddleware",
    "django.middleware.security.SecurityMiddleware",
    "whitenoise.middleware.WhiteNoiseMiddleware",  # phục vụ static của trang quản trị Django khi chạy bằng gunicorn
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "config.urls"
WSGI_APPLICATION = "config.wsgi.application"
AUTH_USER_MODEL = "accounts.User"

TEMPLATES = [
    {
        'BACKEND': 'django.template.backends.django.DjangoTemplates',
        'DIRS': [BASE_DIR / 'templates'],
        'APP_DIRS': True,
        'OPTIONS': {
            'context_processors': [
                'django.template.context_processors.debug',
                'django.template.context_processors.request',
                'django.contrib.auth.context_processors.auth',
                'django.contrib.messages.context_processors.messages',
            ],
        },
    },
]

# Database (SQLite mặc định cho dev, PostgreSQL khi có biến môi trường POSTGRES_DB hoặc DB_HOST)
if os.environ.get("POSTGRES_DB") or os.environ.get("DB_HOST"):
    DATABASES = {
        "default": {
            "ENGINE": "django.db.backends.postgresql",
            "NAME": os.environ.get("POSTGRES_DB") or os.environ.get("DB_NAME", "fish_db"),
            "USER": os.environ.get("POSTGRES_USER") or os.environ.get("DB_USER", "postgres"),
            "PASSWORD": os.environ.get("POSTGRES_PASSWORD") or os.environ.get("DB_PASSWORD", ""),
            "HOST": os.environ.get("POSTGRES_HOST") or os.environ.get("DB_HOST", "localhost"),
            "PORT": os.environ.get("POSTGRES_PORT") or os.environ.get("DB_PORT", "5432"),
        }
    }
else:
    DATABASES = {
        "default": {
            "ENGINE": "django.db.backends.sqlite3",
            "NAME": os.environ.get("SQLITE_DB_PATH", BASE_DIR / "db.sqlite3"),
        }
    }

AUTH_PASSWORD_VALIDATORS = [
    {'NAME': 'django.contrib.auth.password_validation.MinimumLengthValidator', 'OPTIONS': {'min_length': 6}},
]

LANGUAGE_CODE = "vi"
TIME_ZONE = "Asia/Ho_Chi_Minh"
USE_I18N = True
USE_TZ = True

STATIC_URL = "/static/"
STATIC_ROOT = BASE_DIR / "staticfiles"

# Một thư mục gốc dùng chung với AI service (shared Docker volume):
#   STORAGE_ROOT/uploads/...                 ảnh gốc do Django lưu (AI đọc)
#   STORAGE_ROOT/previews/{image_id}/{dapi|red|green|composite}.png   ảnh xem trước do AI ghi
#   STORAGE_ROOT/reports/{case_id}/...       báo cáo PDF
STORAGE_ROOT = os.environ.get("STORAGE_ROOT", str(BASE_DIR / "storage"))
MEDIA_URL = "/media/"  # không public: ảnh bệnh phẩm chỉ truy cập qua API có xác thực
MEDIA_ROOT = Path(os.environ.get("MEDIA_ROOT", str(Path(STORAGE_ROOT) / "uploads")))
FISH_IMAGE_MAX_SIZE = int(os.environ.get("FISH_IMAGE_MAX_SIZE", 256 * 1024 * 1024))  # Z-stack 16-bit dễ > 100 MB
# Z-stack: dồn về 2D (max | focus | mean). Phải trùng AI_ZSTACK_MODE / AI_I_AXIS_CHANNEL_MAX / AI_MAX_VOXELS của AI service.
FISH_ZSTACK_MODE = os.environ.get("FISH_ZSTACK_MODE", "max")
FISH_I_AXIS_CHANNEL_MAX = int(os.environ.get("FISH_I_AXIS_CHANNEL_MAX", "4"))
FISH_MAX_VOXELS = int(os.environ.get("FISH_MAX_VOXELS", "400000000"))
FISH_MAX_PIXELS = int(os.environ.get("FISH_MAX_PIXELS", 64_000_000))
# Thứ tự kênh của TIFF đa kênh (không RGB); phải trùng AI_CHANNEL_ORDER của AI service.
FISH_CHANNEL_ORDER = os.environ.get("FISH_CHANNEL_ORDER", "dapi,green,red")

# AI service: AI_ANALYZE_URL = http://ai:8001/ai/v1/analyze ; job async: <cùng gốc>/jobs/{job_id}
AI_ANALYZE_URL = os.environ.get("AI_ANALYZE_URL", "")
AI_JOBS_URL = os.environ.get("AI_JOBS_URL", "")
AI_TIMEOUT = float(os.environ.get("AI_TIMEOUT", "30"))
AI_JOB_TIMEOUT = float(os.environ.get("AI_JOB_TIMEOUT", "300"))
AI_POLL_INTERVAL = float(os.environ.get("AI_POLL_INTERVAL", "1"))
# Tải ảnh lên (xác nhận) => tự chạy phân tích AI; đặt 0 để tắt (chỉ phân tích khi bấm nút).
AUTO_ANALYZE_ON_UPLOAD = os.environ.get("AUTO_ANALYZE_ON_UPLOAD", "1") == "1"
ANALYSIS_RUN_INLINE = os.environ.get("ANALYSIS_RUN_INLINE", "0") == "1"  # chỉ dùng cho test

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

REST_FRAMEWORK = {
    "DEFAULT_FILTER_BACKENDS": ["django_filters.rest_framework.DjangoFilterBackend"],
    "DEFAULT_AUTHENTICATION_CLASSES": [
        "rest_framework_simplejwt.authentication.JWTAuthentication",
    ],
    "DEFAULT_PERMISSION_CLASSES": [
        "rest_framework.permissions.IsAuthenticated",
    ],
    "DEFAULT_PAGINATION_CLASS": "rest_framework.pagination.PageNumberPagination",
    "PAGE_SIZE": 10,
    "DEFAULT_RENDERER_CLASSES": [
        "rest_framework.renderers.JSONRenderer",
    ],
    "DEFAULT_PARSER_CLASSES": [
        "rest_framework.parsers.JSONParser",
        "rest_framework.parsers.MultiPartParser",
    ],
    "EXCEPTION_HANDLER": "cases.exceptions.api_exception_handler",
}

SIMPLE_JWT = {
    "ACCESS_TOKEN_LIFETIME": timedelta(minutes=int(os.environ.get("JWT_ACCESS_MINUTES", "60"))),
    "REFRESH_TOKEN_LIFETIME": timedelta(days=7),
    "ROTATE_REFRESH_TOKENS": True,
    "BLACKLIST_AFTER_ROTATION": True,
    "AUTH_HEADER_TYPES": ("Bearer",),
}

CORS_ALLOW_ALL_ORIGINS = DEBUG
# Cần khi dùng trang quản trị Django sau proxy/HTTPS, ví dụ https://cdss.example.com
CSRF_TRUSTED_ORIGINS = [o.strip() for o in os.environ.get("CSRF_TRUSTED_ORIGINS", "").split(",") if o.strip()]
CORS_ALLOWED_ORIGINS = [o.strip() for o in os.environ.get("CORS_ALLOWED_ORIGINS", "").split(",") if o.strip()]

REPORT_FONT_PATH = os.environ.get("REPORT_FONT_PATH", "")
REPORT_FONT_BOLD_PATH = os.environ.get("REPORT_FONT_BOLD_PATH", "")
