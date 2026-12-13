FROM python:3.12-slim

ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 PIP_NO_CACHE_DIR=1 STORAGE_ROOT=/data
WORKDIR /srv

# fonts-dejavu-core: font Unicode cho báo cáo PDF (thiếu font thì tiếng Việt mất dấu)
RUN apt-get update && apt-get install -y --no-install-recommends fonts-dejavu-core && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip install -r requirements.txt

COPY . .
# Windows có thể làm file script bị CRLF / mất quyền thực thi
RUN sed -i 's/\r$//' docker/entrypoint.sh && chmod +x docker/entrypoint.sh

# Gom static của trang quản trị Django (khóa tạm chỉ dùng lúc build, không được lưu vào cấu hình chạy)
RUN DJANGO_SECRET_KEY=build-only python manage.py collectstatic --noinput

# uid 1000 trùng với ai_service để hai container cùng đọc/ghi volume dùng chung /data
RUN useradd -u 1000 -m app && mkdir -p /data && chown -R app /data /srv/staticfiles
USER app

EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 CMD ["python", "docker/healthcheck.py"]
ENTRYPOINT ["/srv/docker/entrypoint.sh"]
CMD ["serve"]
