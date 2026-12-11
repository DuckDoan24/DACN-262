FROM python:3.11-slim

ENV PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 STORAGE_ROOT=/data
WORKDIR /srv

RUN apt-get update && apt-get install -y --no-install-recommends libglib2.0-0 curl && rm -rf /var/lib/apt/lists/*

# Mặc định: phân đoạn cổ điển (nhẹ). Dùng Cellpose: --build-arg REQUIREMENTS=requirements-cellpose.txt
ARG REQUIREMENTS=requirements.txt
COPY requirements.txt requirements-cellpose.txt ./
RUN pip install -r ${REQUIREMENTS}

COPY app ./app
RUN useradd -u 1000 -m ai && mkdir -p /data && chown ai /data
USER ai

EXPOSE 8001
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD curl -fs http://localhost:8001/ai/v1/health || exit 1
# 1 worker: hàng đợi job nằm trong bộ nhớ tiến trình
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8001", "--workers", "1"]
