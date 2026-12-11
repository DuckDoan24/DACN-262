"""Đọc ảnh (PNG / TIFF nhiều kênh) -> các kênh DAPI/green/red; ghi ảnh xem trước 8-bit."""
import os
from dataclasses import dataclass, field
from pathlib import Path
from typing import Dict, Optional

import cv2
import numpy as np
import tifffile

TIFF_SUFFIXES = {".tif", ".tiff"}
SUPPORTED_SUFFIXES = TIFF_SUFFIXES | {".png"}
PREVIEW_CHANNELS = ("dapi", "red", "green", "composite")


class ImageError(ValueError):
    """Ảnh không đọc được / không hỗ trợ (HTTP 422)."""


@dataclass
class Channels:
    height: int
    width: int
    raw: Dict[str, np.ndarray] = field(default_factory=dict)   # kênh gốc (float32, đơn vị gốc)
    dtype_max: float = 255.0                                     # giá trị cực đại theo kiểu dữ liệu gốc

    @property
    def names(self):
        return list(self.raw)


def _dtype_max(dtype) -> float:
    if np.issubdtype(dtype, np.integer):
        return float(np.iinfo(dtype).max)
    return 1.0  # float: giả định đã chuẩn hóa


def _read_png(path: Path):
    img = cv2.imread(str(path), cv2.IMREAD_UNCHANGED)
    if img is None:
        raise ImageError("Không đọc được tệp PNG.")
    if img.ndim == 2:
        return img[None], "gray", img.dtype
    if img.shape[2] == 4:
        img = img[:, :, :3]
    rgb = img[:, :, ::-1]  # BGR -> RGB
    return np.moveaxis(rgb, -1, 0), "rgb", img.dtype


def _read_tiff(path: Path):
    try:
        with tifffile.TiffFile(str(path)) as tif:
            series = tif.series[0]
            data, axes = series.asarray(), series.axes
    except Exception as exc:  # noqa: BLE001
        raise ImageError(f"Không đọc được tệp TIFF: {exc}") from exc

    kind = "multi"
    if "S" in axes:                       # photometric RGB: Y X S
        axes = axes.replace("S", "C")
        kind = "rgb"
    for ax in [a for a in axes if a not in "CYX"]:
        pos = axes.index(ax)
        data = data.max(axis=pos) if ax == "Z" else np.take(data, 0, axis=pos)  # Z: max-projection
        axes = axes.replace(ax, "")
    if "C" not in axes:
        data, axes = data[None], "C" + axes
    if set(axes) != set("CYX"):
        raise ImageError(f"Cấu trúc trục TIFF không hỗ trợ: {series.axes}")
    data = np.transpose(data, [axes.index(a) for a in "CYX"])
    if kind == "rgb" and data.shape[0] > 3:
        data = data[:3]
    return data, kind, data.dtype


def load_channels(path: Path, channel_order, max_pixels: int) -> Channels:
    suffix = path.suffix.lower()
    if suffix not in SUPPORTED_SUFFIXES:
        raise ImageError("Chỉ hỗ trợ .png, .tif, .tiff.")
    data, kind, dtype = _read_png(path) if suffix == ".png" else _read_tiff(path)
    n, h, w = data.shape
    if h * w > max_pixels:
        raise ImageError(f"Ảnh quá lớn ({w}x{h}).")
    if h < 16 or w < 16:
        raise ImageError("Ảnh quá nhỏ.")

    if kind == "rgb":
        names = ["red", "green", "dapi"][:n] if n == 3 else ["dapi"]  # R, G, B
    elif n == 1:
        names = ["dapi"]
    else:
        names = list(channel_order)[:n]
        if len(names) < n:
            raise ImageError(f"Ảnh có {n} kênh nhưng AI_CHANNEL_ORDER chỉ khai báo {len(channel_order)}.")
    if "dapi" not in names:
        raise ImageError("Không xác định được kênh DAPI.")

    raw = {name: data[i].astype(np.float32) for i, name in enumerate(names) if name in ("dapi", "red", "green")}
    return Channels(height=h, width=w, raw=raw, dtype_max=_dtype_max(dtype))


def normalize(x: np.ndarray, dtype_max: float, low_pct=1.0, high_pct=99.8, min_range_frac=0.05) -> np.ndarray:
    """Co giãn về [0,1] theo phân vị; khoảng tối thiểu tránh khuếch đại nhiễu ở kênh gần như trống."""
    lo, hi = np.percentile(x, [low_pct, high_pct])
    hi = max(hi, lo + min_range_frac * dtype_max)
    return np.clip((x - lo) / (hi - lo), 0, 1).astype(np.float32)


def to_u8(x01: np.ndarray) -> np.ndarray:
    return np.clip(x01 * 255.0 + 0.5, 0, 255).astype(np.uint8)


def _atomic_write(path: Path, img: np.ndarray):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f".{path.stem}.{os.getpid()}.tmp.png")
    if not cv2.imwrite(str(tmp), img):
        raise OSError(f"Không ghi được {path}")
    os.replace(tmp, path)


def write_previews(preview_dir: Path, norm: Dict[str, np.ndarray], h: int, w: int) -> Dict[str, str]:
    """Ghi dapi/red/green (xám 8-bit) và composite (RGB) -> STORAGE_ROOT/previews/{image_id}/. Xóa kênh cũ đã không còn."""
    written = {}
    for name in ("dapi", "red", "green"):
        target = preview_dir / f"{name}.png"
        if name in norm:
            _atomic_write(target, to_u8(norm[name]))
            written[name] = str(target)
        else:
            target.unlink(missing_ok=True)
    zeros = np.zeros((h, w), np.uint8)
    bgr = np.dstack([
        to_u8(norm["dapi"]) if "dapi" in norm else zeros,
        to_u8(norm["green"]) if "green" in norm else zeros,
        to_u8(norm["red"]) if "red" in norm else zeros,
    ])
    _atomic_write(preview_dir / "composite.png", bgr)
    written["composite"] = str(preview_dir / "composite.png")
    return written
