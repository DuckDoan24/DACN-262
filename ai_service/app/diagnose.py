"""Chẩn đoán vì sao không thấy đốm trên một ảnh cụ thể.

    python -m app.diagnose <ảnh.tif|png> [--out overlay.png] [--sensitive]

In thống kê từng kênh, ngưỡng, số ứng viên và gợi ý nguyên nhân; vẽ ảnh chồng lớp:
  viền xanh lơ = nhân hợp lệ, viền hồng = nhân đã loại, vòng xanh/đỏ = đốm tìm được,
  vòng VÀNG = đốm sẽ xuất hiện nếu hạ ngưỡng (nhạy hơn). Không ghi gì vào STORAGE_ROOT thật."""
import argparse
import dataclasses
import json
import tempfile
from pathlib import Path

import cv2
import numpy as np

from .config import get_settings
from .imaging import load_channels, normalize
from .pipeline import (assign_spots, build_nuclei, detect_spots, flag_excluded, preprocess, run_pipeline, segment_nuclei)


def _channel_stats(ch):
    out = {}
    for name, x in ch.raw.items():
        p = np.percentile(x, [1, 50, 99, 99.9])
        out[name] = {"min": float(x.min()), "p1": float(p[0]), "p50": float(p[1]), "p99": float(p[2]),
                     "p99.9": float(p[3]), "max": float(x.max()), "rel_contrast": round(float((p[2] - p[1]) / ch.dtype_max), 4)}
    return out


def _hints(ch, stats, diag, n_cells):
    hints = []
    if n_cells == 0:
        hints.append("Không tìm thấy nhân nào: kiểm tra kênh DAPI (đúng kênh chưa? AI_CHANNEL_ORDER) hoặc giảm AI_MIN_NUCLEUS_AREA.")
    for color in ("green", "red"):
        if color not in ch.raw:
            hints.append(f"Ảnh KHÔNG có kênh {color}: ảnh chỉ có {ch.names}. Nếu là TIFF đa kênh, kiểm tra AI_CHANNEL_ORDER; "
                         "nếu là PNG, ảnh đã được hợp nhất/xuất sai kênh.")
            continue
        s, d = stats[color], diag.get(color, {})
        if s["rel_contrast"] < 0.01:
            hints.append(f"Kênh {color} gần như phẳng (độ tương phản {s['rel_contrast']}): có thể không có tín hiệu probe, hoặc kênh bị gán nhầm.")
        if d.get("candidates_in_nuclei") == 0 and d.get("candidates_outside_nuclei", 0) > 0:
            hints.append(f"Kênh {color}: có {d['candidates_outside_nuclei']} đốm NẰM NGOÀI nhân -> phân đoạn nhân bỏ sót/quá nhỏ.")
        if d.get("candidates_in_nuclei") == 0 and d.get("candidates_outside_nuclei", 0) == 0:
            hints.append(f"Kênh {color}: không ứng viên nào vượt ngưỡng {d.get('threshold')} (đáp ứng cực đại {d.get('max_response')}). "
                         "Thử --sensitive để xem đốm mờ, hoặc đặt AI_SPOT_K=3.5, AI_SPOT_MIN_RESPONSE=0.02.")
    return hints or ["Không thấy bất thường rõ ràng ở bước phát hiện."]


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("image")
    ap.add_argument("--out", default="diagnose_overlay.png")
    ap.add_argument("--sensitive", action="store_true", help="(luôn vẽ vòng vàng) ngưỡng nhạy hơn: k/2, min_response*0.4")
    args = ap.parse_args(argv)

    cfg = get_settings()
    path = Path(args.image)
    with tempfile.TemporaryDirectory() as tmp:
        tcfg = dataclasses.replace(cfg, storage_root=Path(tmp))
        result = run_pipeline(1, path, tcfg)
        ch = load_channels(path, cfg.channel_order, cfg.max_pixels, cfg.zstack_mode, cfg.i_axis_channel_max, cfg.max_voxels)
        norm, enh = preprocess(ch)
        labels, _ = segment_nuclei(norm["dapi"], enh, cfg)
        nuclei = build_nuclei(labels, cfg)
        flag_excluded(nuclei, cfg)
        sens = dataclasses.replace(cfg, spot_k=cfg.spot_k / 2, spot_min_response=cfg.spot_min_response * 0.4)
        extra = {c: detect_spots(norm[c], labels > 0, sens)[0] for c in ("green", "red") if c in norm}

        zeros = np.zeros_like(norm["dapi"])
        base = (np.dstack([norm["dapi"], norm.get("green", zeros), norm.get("red", zeros)]) * 255).astype(np.uint8)

    img = base.copy()
    for n in nuclei:
        pts = np.array(n.polygon.exterior.coords, np.int32)
        cv2.polylines(img, [pts], True, (180, 105, 255) if n.excluded else (255, 255, 0), 1)
    for c, pts in extra.items():
        for x, y in pts:
            cv2.circle(img, (int(round(x)), int(round(y))), 7, (0, 255, 255), 1)          # vàng (BGR)
    for s in result["spots"]:
        color = (0, 255, 0) if s["color"] == "green" else (0, 0, 255)
        cv2.circle(img, (int(round(s["position"]["x"])), int(round(s["position"]["y"]))), 5, color, 2)
    cv2.imwrite(args.out, img)

    stats, diag = _channel_stats(ch), result["summary"]["spot_detection"]
    report = {
        "image_size": result["summary"]["image_size"],
        "channels_detected": ch.names,
        "channel_stats": stats,
        "cells": {k: result["summary"][k] for k in ("total_cells", "valid_cells", "excluded_cells", "excluded_reasons")},
        "spots_found": result["summary"]["spots_by_color"],
        "spots_if_more_sensitive": {c: len(p) for c, p in extra.items()},
        "spot_detection": diag,
        "hints": _hints(ch, stats, diag, len(nuclei)),
        "overlay": str(Path(args.out).resolve()),
    }
    print(json.dumps(report, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
