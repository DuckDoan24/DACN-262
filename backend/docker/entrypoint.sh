#!/bin/sh
# Entrypoint của backend: chạy migration (có thử lại khi DB chưa sẵn sàng) rồi khởi động máy chủ.
set -e

if [ "${RUN_MIGRATIONS:-1}" = "1" ]; then
  echo "[entrypoint] Áp dụng migration..."
  n=0
  until python manage.py migrate --noinput; do
    n=$((n + 1))
    if [ "$n" -ge 30 ]; then
      echo "[entrypoint] migrate thất bại sau $n lần thử (kiểm tra kết nối CSDL)." >&2
      exit 1
    fi
    echo "[entrypoint] CSDL chưa sẵn sàng hoặc migrate lỗi, thử lại sau 2 giây ($n/30)..."
    sleep 2
  done
fi

case "$1" in
  serve)
    # gthread: nhiều luồng cho mỗi worker; phân tích AI chạy ở luồng nền trong tiến trình này
    exec gunicorn config.wsgi:application \
      --bind 0.0.0.0:8000 \
      --worker-class gthread \
      --workers "${WEB_CONCURRENCY:-2}" \
      --threads "${GUNICORN_THREADS:-4}" \
      --timeout "${GUNICORN_TIMEOUT:-300}" \
      --access-logfile -
    ;;
  *)
    exec "$@"
    ;;
esac
