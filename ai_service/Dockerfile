FROM python:3.11-slim

ENV PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 STORAGE_ROOT=/data CELLPOSE_LOCAL_MODELS_PATH=/models
WORKDIR /srv

RUN apt-get update && apt-get install -y --no-install-recommends libglib2.0-0 curl && rm -rf /var/lib/apt/lists/*

# Mặc định: phân đoạn cổ điển (nhẹ). Dùng Cellpose: --build-arg REQUIREMENTS=requirements-cellpose.txt
# Máy không có GPU nên cài PyTorch bản CPU cho nhẹ: --build-arg TORCH_INDEX=https://download.pytorch.org/whl/cpu
ARG REQUIREMENTS=requirements.txt
ARG TORCH_INDEX=
COPY requirements.txt requirements-cellpose.txt ./
RUN if [ -n "$TORCH_INDEX" ]; then pip install torch torchvision --index-url "$TORCH_INDEX"; fi
RUN pip install -r ${REQUIREMENTS}

COPY app ./app
# uid 1000 trùng với backend để hai container cùng đọc/ghi volume dùng chung /data; /models lưu model Cellpose tải về
RUN useradd -u 1000 -m ai && mkdir -p /data /models && chown ai /data /models
USER ai

EXPOSE 8001
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD curl -fs http://localhost:8001/ai/v1/health || exit 1
# 1 worker: hàng đợi job nằm trong bộ nhớ tiến trình
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8001", "--workers", "1"]
