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
    z_planes: int = 1                                            # số lát Z đã được dồn (1 = ảnh 2D)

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


ZSTACK_MODES = ("max", "focus", "mean")


def _focus_scores(plane: np.ndarray) -> float:
    """Phương sai của Laplacian (số càng lớn càng nét). plane: (Y, X) float32."""
    lap = 4 * plane[1:-1, 1:-1] - plane[:-2, 1:-1] - plane[2:, 1:-1] - plane[1:-1, :-2] - plane[1:-1, 2:]
    return float(lap.var())


def project_z(data: np.ndarray, mode: str) -> np.ndarray:
    """data: (Z, C, Y, X) -> (C, Y, X). Z-stack được dồn về ảnh 2D trước khi phân tích."""
    if data.shape[0] == 1:
        return data[0]
    if mode == "max":
        return data.max(axis=0)
    if mode == "mean":
        return data.mean(axis=0).astype(np.float32)
    if mode == "focus":  # chọn lát nét nhất riêng cho từng kênh
        out = np.empty(data.shape[1:], data.dtype)
        for c in range(data.shape[1]):
            scores = [_focus_scores(data[z, c].astype(np.float32)) for z in range(data.shape[0])]
            out[c] = data[int(np.argmax(scores)), c]
        return out
    raise ImageError(f"AI_ZSTACK_MODE không hợp lệ: {mode} (chọn {', '.join(ZSTACK_MODES)}).")


def _read_tiff(path: Path, zstack_mode: str, i_axis_channel_max: int, max_voxels: int):
    try:
        with tifffile.TiffFile(str(path)) as tif:
            series = tif.series[0]
            axes = series.axes
            if int(np.prod(series.shape)) > max_voxels:
                raise ImageError(f"Ảnh quá lớn ({'x'.join(map(str, series.shape))}).")
            data = series.asarray()
    except ImageError:
        raise
    except Exception as exc:  # noqa: BLE001
        raise ImageError(f"Không đọc được tệp TIFF: {exc}") from exc

    kind = "multi"
    if "S" in axes:                       # photometric RGB: Y X S
        axes, kind = axes.replace("S", "C"), "rgb"
    # Trục chung 'I'/'Q' (nhiều trang không metadata): ít trang -> kênh, nhiều trang -> Z-stack
    for generic in [a for a in axes if a in "IQ"]:
        pos = axes.index(generic)
        if "Z" in axes and "C" in axes:
            data, axes = np.take(data, 0, axis=pos), axes.replace(generic, "")
        elif "C" not in axes and data.shape[pos] <= i_axis_channel_max:
            axes = axes.replace(generic, "C")
        elif "Z" not in axes:
            axes = axes.replace(generic, "Z")
        else:
            axes = axes.replace(generic, "C")
    for ax in [a for a in axes if a not in "ZCYX"]:     # T và trục lạ: lấy khung đầu
        data = np.take(data, 0, axis=axes.index(ax))
        axes = axes.replace(ax, "")
    if "Y" not in axes or "X" not in axes:
        raise ImageError(f"Cấu trúc trục TIFF không hỗ trợ: {series.axes}")
    for need in ("Z", "C"):
        if need not in axes:
            data, axes = data[None], need + axes
    data = np.transpose(data, [axes.index(a) for a in "ZCYX"])
    n_planes = data.shape[0]
    data = project_z(data, zstack_mode)
    if kind == "rgb" and data.shape[0] > 3:
        data = data[:3]
    return data, kind, data.dtype, n_planes


def load_channels(path: Path, channel_order, max_pixels: int, zstack_mode: str = "max",
                  i_axis_channel_max: int = 4, max_voxels: int = 400_000_000) -> Channels:
    suffix = path.suffix.lower()
    if suffix not in SUPPORTED_SUFFIXES:
        raise ImageError("Chỉ hỗ trợ .png, .tif, .tiff.")
    if suffix == ".png":
        (data, kind, dtype), n_planes = _read_png(path), 1
    else:
        data, kind, dtype, n_planes = _read_tiff(path, zstack_mode, i_axis_channel_max, max_voxels)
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
    return Channels(height=h, width=w, raw=raw, dtype_max=_dtype_max(dtype), z_planes=n_planes)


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
