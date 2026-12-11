"""Pipeline: tiền xử lý -> phân đoạn nhân (DAPI) -> phát hiện đốm (red/green) -> gán đốm vào nhân -> thống kê.

Tọa độ trả về là pixel của ảnh gốc (gốc trên-trái, x sang phải, y xuống), khớp với Canvas của frontend."""
import logging
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Dict, List, Optional

import cv2
import numpy as np
from scipy import ndimage as ndi
from shapely.geometry import Point, Polygon
from shapely.prepared import prep
from shapely.strtree import STRtree
from skimage.feature import peak_local_max
from skimage.filters import threshold_otsu
from skimage.measure import label, regionprops
from skimage.morphology import disk, h_maxima, remove_small_objects
from skimage.segmentation import watershed

from .config import Settings
from .imaging import Channels, load_channels, normalize, write_previews

log = logging.getLogger("ai.pipeline")


# ----------------------------------------------------------------------------- 1. Tiền xử lý
def preprocess(ch: Channels):
    """Tách kênh, lọc nhiễu, chuẩn hóa dải sáng. Trả (norm: dict kênh [0,1] đã lọc, dapi_enh: ảnh DAPI đã CLAHE)."""
    norm = {}
    for name, x in ch.raw.items():
        if name == "dapi":
            x = cv2.GaussianBlur(x, (0, 0), 1.0)                   # lọc nhiễu Gaussian cho nhân
        else:
            x = cv2.medianBlur(x.astype(np.float32), 3)             # median: bỏ hot pixel, giữ đốm nhỏ
        norm[name] = normalize(x, ch.dtype_max)
    u8 = np.clip(norm["dapi"] * 255, 0, 255).astype(np.uint8)
    dapi_enh = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8)).apply(u8)   # CLAHE cân bằng dải sáng
    return norm, dapi_enh


# ----------------------------------------------------------------------------- 2. Phân đoạn nhân
def _segment_classical(dapi_enh: np.ndarray, cfg: Settings) -> np.ndarray:
    smooth = cv2.GaussianBlur(dapi_enh, (0, 0), 2.0)
    if smooth.max() - smooth.min() < 10:             # ảnh gần như trống
        return np.zeros(dapi_enh.shape, np.int32)
    mask = smooth > threshold_otsu(smooth)
    mask = ndi.binary_opening(mask, structure=disk(2))
    mask = ndi.binary_fill_holes(mask)
    mask = remove_small_objects(mask, max_size=cfg.min_nucleus_area - 1)
    return _split_touching(mask, cfg)


def _split_touching(mask: np.ndarray, cfg: Settings) -> np.ndarray:
    """Watershed trên bản đồ khoảng cách để tách nhân dính nhau."""
    if not mask.any():
        return np.zeros(mask.shape, np.int32)
    dist = ndi.gaussian_filter(ndi.distance_transform_edt(mask), 1.0)
    markers = label(h_maxima(dist, cfg.split_h))
    return watershed(-dist, markers, mask=mask).astype(np.int32)


def _segment_cellpose(dapi01: np.ndarray, cfg: Settings) -> np.ndarray:
    from cellpose import models  # import muộn: thư viện nặng và tùy chọn

    model = models.CellposeModel(gpu=cfg.cellpose_gpu)
    masks = model.eval(dapi01, diameter=cfg.cellpose_diameter or None)[0]
    return masks.astype(np.int32)


def segment_nuclei(norm_dapi: np.ndarray, dapi_enh: np.ndarray, cfg: Settings):
    """Trả (labels, tên bộ phân đoạn thực sự dùng)."""
    if cfg.segmenter == "cellpose":
        try:
            labels = _segment_cellpose(norm_dapi, cfg)
            # Cellpose đôi khi để dính nhân: chạy thêm Watershed trên từng mặt nạ lớn bất thường
            return _refine_with_watershed(labels, cfg), "cellpose+watershed"
        except Exception as exc:  # noqa: BLE001 - thiếu thư viện/mô hình/GPU
            log.warning("Cellpose không dùng được (%s); chuyển sang phân đoạn cổ điển.", exc)
    return _segment_classical(dapi_enh, cfg), "classical"


def _refine_with_watershed(labels: np.ndarray, cfg: Settings) -> np.ndarray:
    return _split_touching(labels > 0, cfg) if labels.any() and cfg.split_h > 0 else labels


# ----------------------------------------------------------------------------- 3. Đa giác nhân
@dataclass
class Nucleus:
    polygon: Polygon
    area: float
    solidity: float
    touches_border: bool
    excluded: bool = False
    reason: Optional[str] = None


def _largest_polygon(geom) -> Optional[Polygon]:
    if geom.is_empty:
        return None
    if geom.geom_type == "Polygon":
        return geom
    parts = [g for g in getattr(geom, "geoms", []) if g.geom_type == "Polygon"]
    return max(parts, key=lambda g: g.area) if parts else None


def _mask_to_polygon(mask: np.ndarray) -> Optional[Polygon]:
    contours, _ = cv2.findContours(mask.astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    if not contours:
        return None
    contour = max(contours, key=cv2.contourArea)
    contour = cv2.approxPolyDP(contour, 1.0, True)
    if len(contour) < 3:
        return None
    poly = Polygon([(float(x), float(y)) for x, y in contour[:, 0, :]])
    if not poly.is_valid:                      # backend từ chối đa giác tự cắt: sửa trước khi trả về
        poly = _largest_polygon(poly.buffer(0))
    if poly is None or poly.is_empty or poly.area <= 0 or not poly.is_valid:
        return None
    return poly


def build_nuclei(labels: np.ndarray, cfg: Settings) -> List[Nucleus]:
    h, w = labels.shape
    nuclei = []
    for region in regionprops(labels):
        if region.area < cfg.min_nucleus_area:
            continue
        y0, x0, y1, x1 = region.bbox
        # đệm 1px để contour không bị cắt ở mép bbox
        pad = np.pad(region.image, 1)
        poly = _mask_to_polygon(pad)
        if poly is None:
            continue
        poly = Polygon([(x + x0 - 1, y + y0 - 1) for x, y in poly.exterior.coords[:-1]])
        if not poly.is_valid or poly.area <= 0:
            continue
        nuclei.append(Nucleus(
            polygon=poly, area=float(region.area), solidity=float(region.solidity),
            touches_border=bool(y0 == 0 or x0 == 0 or y1 == h or x1 == w),
        ))
    return nuclei


def flag_excluded(nuclei: List[Nucleus], cfg: Settings):
    """Tự loại nhân không đáng tin: chạm mép ảnh, hình dạng lõm/vỡ, hoặc quá lớn (cụm chưa tách). Bác sĩ có thể khôi phục."""
    if not nuclei:
        return
    median_area = float(np.median([n.area for n in nuclei]))
    for n in nuclei:
        if cfg.exclude_border and n.touches_border:
            n.excluded, n.reason = True, "border"
        elif n.solidity < cfg.min_solidity:
            n.excluded, n.reason = True, "low_solidity"
        elif len(nuclei) >= 4 and n.area > cfg.max_area_factor * median_area:
            n.excluded, n.reason = True, "oversized"


# ----------------------------------------------------------------------------- 4. Đốm huỳnh quang
def _log_response(channel01: np.ndarray, sigmas) -> np.ndarray:
    """LoG chuẩn hóa theo scale, lấy cực đại qua các tỉ lệ (đốm sáng -> đáp ứng dương)."""
    best = None
    for sigma in sigmas:
        background = cv2.GaussianBlur(channel01, (0, 0), sigma * 6)
        x = channel01 - background                     # không cắt âm: giữ nhiễu đối xứng để MAD đúng
        r = -ndi.gaussian_laplace(x, sigma) * sigma ** 2
        best = r if best is None else np.maximum(best, r)
    return best


def detect_spots(channel01: np.ndarray, nuclei_mask: np.ndarray, cfg: Settings):
    """DoG/LoG đa tỉ lệ + cực trị cục bộ. Trả (list (x, y) subpixel trong vùng nhân, dict chẩn đoán)."""
    response = _log_response(channel01, cfg.spot_sigmas)
    region = ndi.binary_dilation(nuclei_mask, structure=disk(2))
    diag = {"channel_p50": round(float(np.percentile(channel01, 50)), 4),
            "channel_p99": round(float(np.percentile(channel01, 99)), 4),
            "max_response": round(float(response.max()), 4)}
    if not region.any():
        return [], {**diag, "threshold": None, "candidates_in_nuclei": 0, "candidates_outside_nuclei": 0}
    vals = response[region]
    med = float(np.median(vals))
    mad = float(np.median(np.abs(vals - med))) * 1.4826
    threshold = max(med + cfg.spot_k * mad, cfg.spot_min_response)

    def peaks_in(labels):
        return peak_local_max(
            response, min_distance=cfg.spot_min_distance, threshold_abs=threshold,
            labels=labels, exclude_border=False, num_peaks=cfg.max_spots_per_channel,
        )

    peaks = peaks_in(region.astype(np.int32))
    outside = len(peaks_in(np.ones(response.shape, np.int32))) - len(peaks)   # đốm có nhưng nằm ngoài mọi nhân
    diag.update(noise_mad=round(mad, 4), threshold=round(threshold, 4),
                candidates_in_nuclei=int(len(peaks)), candidates_outside_nuclei=int(max(outside, 0)))

    h, w = channel01.shape
    x = channel01 - cv2.GaussianBlur(channel01, (0, 0), cfg.spot_sigmas[0] * 6)
    points = []
    for py, px in peaks:                                            # tinh chỉnh tâm: trọng tâm cường độ 3x3
        y0, y1, x0, x1 = max(py - 1, 0), min(py + 2, h), max(px - 1, 0), min(px + 2, w)
        win = np.clip(x[y0:y1, x0:x1], 0, None)
        total = float(win.sum())
        if total <= 0:
            points.append((float(px), float(py)))
            continue
        ys, xs = np.mgrid[y0:y1, x0:x1]
        points.append((float((xs * win).sum() / total), float((ys * win).sum() / total)))
    return points, diag


# ----------------------------------------------------------------------------- 5. Gán đốm vào nhân
def assign_spots(nuclei: List[Nucleus], spots: List[dict]):
    """Point-in-polygon (Shapely). Trả (spots nằm trong ít nhất một nhân, chỉ số nhân tương ứng).
    Quy tắc giống backend: nhân hợp lệ ưu tiên hơn nhân đã loại."""
    if not nuclei:
        return [], []
    order = sorted(range(len(nuclei)), key=lambda i: (nuclei[i].excluded, i))
    prepared = [(i, prep(nuclei[i].polygon)) for i in order]
    tree = STRtree([nuclei[i].polygon for i in order])
    kept, owners = [], []
    for spot in spots:
        pt = Point(spot["position"]["x"], spot["position"]["y"])
        candidates = sorted(int(c) for c in tree.query(pt))
        owner = next((prepared[c][0] for c in candidates if prepared[c][1].covers(pt)), None)
        if owner is not None:
            kept.append(spot)
            owners.append(owner)
    return kept, owners


# ----------------------------------------------------------------------------- Chạy toàn bộ
def run_pipeline(image_id: int, image_path: Path, cfg: Settings) -> dict:
    t0 = time.perf_counter()
    ch = load_channels(image_path, cfg.channel_order, cfg.max_pixels, cfg.zstack_mode, cfg.i_axis_channel_max, cfg.max_voxels)
    norm, dapi_enh = preprocess(ch)

    labels, segmenter = segment_nuclei(norm["dapi"], dapi_enh, cfg)
    nuclei = build_nuclei(labels, cfg)
    flag_excluded(nuclei, cfg)

    nuclei_mask = labels > 0
    raw_spots, spot_diag = [], {}
    for color in ("green", "red"):
        if color in norm:
            pts, spot_diag[color] = detect_spots(norm[color], nuclei_mask, cfg)
            for x, y in pts:
                x, y = min(max(x, 0.0), ch.width - 1.0), min(max(y, 0.0), ch.height - 1.0)
                raw_spots.append({"position": {"x": round(x, 2), "y": round(y, 2)}, "color": color})
    spots, owners = assign_spots(nuclei, raw_spots)

    # Preview chuẩn hóa từ ảnh GỐC (chưa lọc) để trùng byte-by-byte với preview Django tạo lúc upload.
    preview_norm = {name: normalize(x, ch.dtype_max) for name, x in ch.raw.items()}
    preview_dir = cfg.storage_root / "previews" / str(int(image_id))
    previews = write_previews(preview_dir, preview_norm, ch.height, ch.width)

    per_cell = [{"green": 0, "red": 0} for _ in nuclei]
    for spot, owner in zip(spots, owners):
        per_cell[owner][spot["color"]] += 1
    valid = [i for i, n in enumerate(nuclei) if not n.excluded]
    by_color = {c: sum(1 for s in spots if s["color"] == c) for c in ("green", "red")}

    cells = [
        {
            "position": {"type": "polygon",
                         "points": [{"x": round(x, 2), "y": round(y, 2)} for x, y in n.polygon.exterior.coords[:-1]]},
            "is_excluded": n.excluded,
            "classification": None,   # phân loại bình thường/đột biến do backend áp dụng theo ngưỡng của ca
        }
        for n in nuclei
    ]
    return {
        "cells": cells,
        "spots": spots,
        "summary": {
            "segmenter": segmenter,
            "image_size": {"width": ch.width, "height": ch.height},
            "channels": ch.names,
            "z_planes": ch.z_planes,
            "zstack_mode": cfg.zstack_mode if ch.z_planes > 1 else None,
            "total_cells": len(nuclei),
            "valid_cells": len(valid),
            "excluded_cells": len(nuclei) - len(valid),
            "excluded_reasons": {r: sum(1 for n in nuclei if n.reason == r) for r in {n.reason for n in nuclei if n.reason}},
            "spots_by_color": by_color,
            "dropped_spots_outside_nuclei": len(raw_spots) - len(spots),
            "spot_detection": spot_diag,   # chẩn đoán: ngưỡng, nhiễu, số ứng viên trong/ngoài nhân
            "previews": sorted(previews),
            "elapsed_seconds": round(time.perf_counter() - t0, 3),
        },
    }
