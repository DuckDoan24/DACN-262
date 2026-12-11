"""Ảnh xem trước PNG 8-bit, tạo NGAY khi tải ảnh lên (không chờ phân tích AI).

Ghi vào STORAGE_ROOT/previews/{image_id}/{dapi,red,green,composite}.png — cùng vị trí AI service dùng.
QUY ƯỚC PHẢI GIỐNG ai_service/app/imaging.py (cách gán kênh + chuẩn hóa phân vị): nếu đổi một bên phải đổi cả bên kia.
  - PNG / TIFF RGB: R = red, G = green, B = dapi. Ảnh xám: chỉ dapi.
  - TIFF đa kênh: thứ tự theo settings.FISH_CHANNEL_ORDER (mặc định dapi,green,red).
  - Z-stack: dồn về 2D theo settings.FISH_ZSTACK_MODE (max | focus | mean). TIFF nhiều trang không metadata (trục 'I'):
    <= FISH_I_AXIS_CHANNEL_MAX trang => các kênh, nhiều hơn => Z-stack.
"""
import logging
import os
from pathlib import Path

import numpy as np
from django.conf import settings
from PIL import Image

from .storage import CHANNELS, preview_path

log = logging.getLogger(__name__)
TIFF_SUFFIXES = {".tif", ".tiff"}


class PreviewError(ValueError):
    """Ảnh không đọc/diễn giải được thành các kênh."""


# ----------------------------------------------------------------------------- đọc ảnh
def _dtype_max(dtype) -> float:
    return float(np.iinfo(dtype).max) if np.issubdtype(dtype, np.integer) else 1.0


def _read_png(path: Path):
    try:
        with Image.open(path) as im:
            im.load()
            if im.mode in ("RGBA", "LA", "P", "CMYK", "1"):
                im = im.convert("RGB" if im.mode != "1" else "L")
            data = np.asarray(im)
    except Exception as exc:  # noqa: BLE001
        raise PreviewError(f"Không đọc được PNG: {exc}") from exc
    if data.ndim == 2:
        return data[None], "gray"
    return np.moveaxis(data[:, :, :3], -1, 0), "rgb"


def _focus_score(plane):
    """Phương sai của Laplacian (càng lớn càng nét). Giống ai_service/app/imaging.py."""
    lap = 4 * plane[1:-1, 1:-1] - plane[:-2, 1:-1] - plane[2:, 1:-1] - plane[1:-1, :-2] - plane[1:-1, 2:]
    return float(lap.var())


def project_z(data, mode):
    """data: (Z, C, Y, X) -> (C, Y, X)."""
    if data.shape[0] == 1:
        return data[0]
    if mode == "max":
        return data.max(axis=0)
    if mode == "mean":
        return data.mean(axis=0).astype(np.float32)
    if mode == "focus":
        out = np.empty(data.shape[1:], data.dtype)
        for c in range(data.shape[1]):
            scores = [_focus_score(data[z, c].astype(np.float32)) for z in range(data.shape[0])]
            out[c] = data[int(np.argmax(scores)), c]
        return out
    raise PreviewError(f"FISH_ZSTACK_MODE không hợp lệ: {mode} (chọn max, focus hoặc mean).")


def _read_tiff(path: Path):
    import tifffile

    mode = getattr(settings, "FISH_ZSTACK_MODE", "max")
    i_max = getattr(settings, "FISH_I_AXIS_CHANNEL_MAX", 4)
    try:
        with tifffile.TiffFile(str(path)) as tif:
            series = tif.series[0]
            axes = series.axes
            if int(np.prod(series.shape)) > getattr(settings, "FISH_MAX_VOXELS", 400_000_000):
                raise PreviewError(f"Ảnh quá lớn ({'x'.join(map(str, series.shape))}).")
            data = series.asarray()
    except PreviewError:
        raise
    except Exception as exc:  # noqa: BLE001
        raise PreviewError(f"Không đọc được TIFF: {exc}") from exc
    kind = "multi"
    if "S" in axes:
        axes, kind = axes.replace("S", "C"), "rgb"
    # Trục chung 'I'/'Q' (nhiều trang không metadata): ít trang -> kênh, nhiều trang -> Z-stack
    for generic in [a for a in axes if a in "IQ"]:
        pos = axes.index(generic)
        if "Z" in axes and "C" in axes:
            data, axes = np.take(data, 0, axis=pos), axes.replace(generic, "")
        elif "C" not in axes and data.shape[pos] <= i_max:
            axes = axes.replace(generic, "C")
        elif "Z" not in axes:
            axes = axes.replace(generic, "Z")
        else:
            axes = axes.replace(generic, "C")
    for ax in [a for a in axes if a not in "ZCYX"]:
        data = np.take(data, 0, axis=axes.index(ax))
        axes = axes.replace(ax, "")
    if "Y" not in axes or "X" not in axes:
        raise PreviewError(f"Cấu trúc trục TIFF không hỗ trợ: {series.axes}")
    for need in ("Z", "C"):
        if need not in axes:
            data, axes = data[None], need + axes
    data = project_z(np.transpose(data, [axes.index(a) for a in "ZCYX"]), mode)
    return (data[:3] if kind == "rgb" and data.shape[0] > 3 else data), kind


def load_channels(path: Path):
    """Trả ({tên: float32 HxW}, dtype_max)."""
    suffix = path.suffix.lower()
    data, kind = _read_tiff(path) if suffix in TIFF_SUFFIXES else _read_png(path)
    n, h, w = data.shape
    if h * w > getattr(settings, "FISH_MAX_PIXELS", 64_000_000):
        raise PreviewError(f"Ảnh quá lớn ({w}x{h}).")
    if kind == "rgb":
        names = ["red", "green", "dapi"] if n == 3 else ["dapi"]
    elif n == 1:
        names = ["dapi"]
    else:
        order = [c.strip() for c in getattr(settings, "FISH_CHANNEL_ORDER", "dapi,green,red").split(",")]
        if len(order) < n:
            raise PreviewError(f"Ảnh có {n} kênh nhưng FISH_CHANNEL_ORDER chỉ khai báo {len(order)}.")
        names = order[:n]
    if "dapi" not in names:
        raise PreviewError("Không xác định được kênh DAPI.")
    channels = {name: data[i].astype(np.float32) for i, name in enumerate(names) if name in ("dapi", "red", "green")}
    return channels, _dtype_max(data.dtype)


# ----------------------------------------------------------------------------- chuẩn hóa & ghi
def normalize(x, dtype_max, low_pct=1.0, high_pct=99.8, min_range_frac=0.05):
    lo, hi = np.percentile(x, [low_pct, high_pct])
    hi = max(hi, lo + min_range_frac * dtype_max)
    return np.clip((x - lo) / (hi - lo), 0, 1).astype(np.float32)


def _u8(x01):
    return np.clip(x01 * 255.0 + 0.5, 0, 255).astype(np.uint8)


def _write_png(path: Path, array):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f".{path.stem}.{os.getpid()}.tmp.png")
    Image.fromarray(array).save(tmp, "PNG")
    os.replace(tmp, path)  # ghi nguyên tử: không bao giờ lộ file dở dang


def remove_previews(image_id: int):
    for channel in CHANNELS:
        preview_path(image_id, channel).unlink(missing_ok=True)


def generate_previews(image) -> list:
    """Đọc ảnh gốc của FishImage và ghi các PNG xem trước. Trả danh sách kênh đã ghi."""
    if not image.original_file:
        raise PreviewError("Ảnh chưa có tệp gốc.")
    channels, dtype_max = load_channels(Path(image.original_file.path))
    normed = {name: normalize(x, dtype_max) for name, x in channels.items()}
    h, w = normed["dapi"].shape
    zeros = np.zeros((h, w), np.uint8)
    written = []
    for name in ("dapi", "red", "green"):
        if name in normed:
            _write_png(preview_path(image.id, name), _u8(normed[name]))
            written.append(name)
        else:
            preview_path(image.id, name).unlink(missing_ok=True)
    rgb = np.dstack([
        _u8(normed["red"]) if "red" in normed else zeros,
        _u8(normed["green"]) if "green" in normed else zeros,
        _u8(normed["dapi"]),
    ])
    _write_png(preview_path(image.id, "composite"), rgb)
    return written + ["composite"]


def ensure_previews(image) -> bool:
    """Tạo bù cho ảnh tải lên trước khi có tính năng này (hoặc preview bị xóa). Không ném lỗi."""
    if preview_path(image.id, "composite").is_file():
        return True
    try:
        generate_previews(image)
        return True
    except (PreviewError, OSError, ValueError) as exc:
        log.warning("Không tạo được preview cho ảnh %s: %s", image.id, exc)
        return False
