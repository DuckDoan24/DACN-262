"""Cấu hình qua biến môi trường. Giá trị mặc định phù hợp ảnh ~1024x1024, vật kính 40x-63x."""
import os
from dataclasses import dataclass, field
from pathlib import Path


def _f(name, default):
    return float(os.environ.get(name, default))


def _i(name, default):
    return int(os.environ.get(name, default))


@dataclass(frozen=True)
class Settings:
    # Thư mục gốc dùng chung với Django (cùng volume). Ảnh gốc: STORAGE_ROOT/uploads, preview: STORAGE_ROOT/previews
    storage_root: Path = field(default_factory=lambda: Path(os.environ.get("STORAGE_ROOT", "/data")))
    # Thứ tự kênh của TIFF đa kênh (không phải RGB). PNG/TIFF RGB luôn là R=red, G=green, B=dapi.
    channel_order: tuple = field(
        default_factory=lambda: tuple(c.strip() for c in os.environ.get("AI_CHANNEL_ORDER", "dapi,green,red").split(","))
    )
    segmenter: str = os.environ.get("AI_SEGMENTER", "classical")  # classical | cellpose
    cellpose_gpu: bool = os.environ.get("AI_CELLPOSE_GPU", "1") == "1"
    cellpose_diameter: float = _f("AI_CELLPOSE_DIAMETER", 0)  # 0 = Cellpose tự ước lượng

    # Z-stack: max (chiếu cường độ cực đại, mặc định) | focus (lát nét nhất theo phương sai Laplacian) | mean
    zstack_mode: str = os.environ.get("AI_ZSTACK_MODE", "max")
    # TIFF nhiều trang KHÔNG có metadata (trục 'I'): <= số này coi là các KÊNH, lớn hơn coi là Z-stack
    i_axis_channel_max: int = _i("AI_I_AXIS_CHANNEL_MAX", 4)
    max_voxels: int = _i("AI_MAX_VOXELS", 400_000_000)

    workers: int = _i("AI_WORKERS", 1)  # 1 để không tranh chấp GPU
    sync_timeout: float = _f("AI_SYNC_TIMEOUT", 120)
    job_ttl: float = _f("AI_JOB_TTL", 3600)
    max_jobs: int = _i("AI_MAX_JOBS", 500)
    max_pixels: int = _i("AI_MAX_PIXELS", 64_000_000)

    # --- Phân đoạn nhân ---
    min_nucleus_area: int = _i("AI_MIN_NUCLEUS_AREA", 300)  # px
    max_area_factor: float = _f("AI_MAX_AREA_FACTOR", 3.0)  # > 3 x diện tích trung vị => loại (cụm chưa tách)
    min_solidity: float = _f("AI_MIN_SOLIDITY", 0.85)  # dưới ngưỡng => nhân vỡ/dính, tự loại
    split_h: float = _f("AI_SPLIT_H", 2.0)  # độ sâu "cổ thắt" (px) để tách nhân dính bằng Watershed
    exclude_border: bool = os.environ.get("AI_EXCLUDE_BORDER", "1") == "1"

    # --- Phát hiện đốm ---
    # Đa tỉ lệ: đốm 40x ~ 3px, 63x ~ 5px, 100x ~ 8px đường kính (sigma ~ bán kính / 1.4). Lấy đáp ứng cực đại qua các tỉ lệ.
    spot_sigmas: tuple = field(
        default_factory=lambda: tuple(float(v) for v in os.environ.get("AI_SPOT_SIGMAS", "1.5,2.0,3.0").split(",") if v.strip())
    )
    spot_k: float = _f("AI_SPOT_K", 6.0)  # ngưỡng = median + k * MAD (đo trong vùng nhân)
    spot_min_response: float = _f("AI_SPOT_MIN_RESPONSE", 0.05)  # sàn tuyệt đối trên thang [0,1]
    spot_min_distance: int = _i("AI_SPOT_MIN_DISTANCE", 3)
    max_spots_per_channel: int = _i("AI_MAX_SPOTS", 5000)


def get_settings() -> Settings:
    return Settings()
