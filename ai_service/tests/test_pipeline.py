import time

import numpy as np
import pytest
from shapely.geometry import Polygon

from app.config import Settings
from app.pipeline import run_pipeline
from tests.synth import make_fish, save_png_rgb, save_tiff


@pytest.fixture
def cfg(tmp_path):
    return Settings(storage_root=tmp_path)


def _match(pred, truth, tol=3.0):
    used, tp = set(), 0
    for tx, ty in truth:
        cand = [(np.hypot(pred[i][0] - tx, pred[i][1] - ty), i) for i in range(len(pred)) if i not in used]
        if cand and min(cand)[0] <= tol:
            used.add(min(cand)[1])
            tp += 1
    return tp


def _check(result, nuclei, truth):
    cells, spots = result["cells"], result["spots"]
    # mọi đa giác hợp lệ (backend từ chối đa giác tự cắt)
    for c in cells:
        poly = Polygon([(p["x"], p["y"]) for p in c["position"]["points"]])
        assert poly.is_valid and poly.area > 0
    # 9 nhân thật (gồm cặp dính được tách thành 2) -> sai lệch tối đa 1
    assert abs(len(cells) - len(nuclei)) <= 1, len(cells)
    # nhân chạm mép bị loại; cặp dính phải tách (>= 8 nhân hợp lệ)
    assert sum(c["is_excluded"] for c in cells) >= 1
    assert result["summary"]["valid_cells"] >= len(nuclei) - 2
    for color in ("red", "green"):
        pred = [(s["position"]["x"], s["position"]["y"]) for s in spots if s["color"] == color]
        gt = [(x, y) for x, y, _ in truth[color]]
        tp = _match(pred, gt)
        recall, precision = tp / len(gt), tp / max(len(pred), 1)
        assert recall >= 0.9, (color, recall)
        assert precision >= 0.9, (color, precision)


def test_tiff_multichannel(cfg, tmp_path):
    chans, nuclei, truth = make_fish()
    path = tmp_path / "uploads" / "a.tiff"
    path.parent.mkdir()
    save_tiff(path, chans)
    result = run_pipeline(7, path, cfg)
    _check(result, nuclei, truth)
    assert result["summary"]["channels"] == ["dapi", "green", "red"]
    for name in ("dapi", "red", "green", "composite"):
        assert (tmp_path / "previews" / "7" / f"{name}.png").is_file()


def test_png_rgb(cfg, tmp_path):
    chans, nuclei, truth = make_fish(seed=3)
    path = tmp_path / "a.png"
    save_png_rgb(path, chans)
    _check(run_pipeline(1, path, cfg), nuclei, truth)


def test_spots_only_inside_nuclei_and_coordinates_in_image(cfg, tmp_path):
    chans, _, _ = make_fish(seed=5)
    path = tmp_path / "a.tiff"
    save_tiff(path, chans)
    result = run_pipeline(1, path, cfg)
    polys = [Polygon([(p["x"], p["y"]) for p in c["position"]["points"]]) for c in result["cells"]]
    from shapely.geometry import Point
    for s in result["spots"]:
        x, y = s["position"]["x"], s["position"]["y"]
        assert 0 <= x <= 511 and 0 <= y <= 511
        assert any(p.covers(Point(x, y)) for p in polys)


def test_blank_image_returns_empty_not_error(cfg, tmp_path):
    chans = {k: np.full((256, 256), 500, np.uint16) for k in ("dapi", "red", "green")}
    path = tmp_path / "blank.tiff"
    save_tiff(path, chans)
    result = run_pipeline(1, path, cfg)
    assert result["cells"] == [] and result["spots"] == []


def test_dapi_only_gray_png(cfg, tmp_path):
    import cv2
    chans, _, _ = make_fish()
    path = tmp_path / "g.png"
    cv2.imwrite(str(path), (chans["dapi"] >> 8).astype(np.uint8))
    result = run_pipeline(2, path, cfg)
    assert result["cells"] and result["spots"] == []
    assert not (tmp_path / "previews" / "2" / "red.png").exists()


def test_performance_1024(cfg, tmp_path):
    """NFR: pipeline cho ảnh 1024x1024 <= 8 giây."""
    chans, _, _ = make_fish(size=1024, seed=1)
    path = tmp_path / "big.tiff"
    save_tiff(path, chans)
    t = time.perf_counter()
    run_pipeline(1, path, cfg)
    assert time.perf_counter() - t <= 8.0


def test_harder_noise_dim_spots_uneven_background(cfg, tmp_path):
    chans, nuclei, truth = make_fish(seed=11, noise=0.03, spot_amp=0.45, uneven_bg=0.12)
    path = tmp_path / "hard.tiff"
    save_tiff(path, chans)
    result = run_pipeline(1, path, cfg)
    assert abs(len(result["cells"]) - len(nuclei)) <= 1
    for color in ("red", "green"):
        pred = [(s["position"]["x"], s["position"]["y"]) for s in result["spots"] if s["color"] == color]
        gt = [(x, y) for x, y, _ in truth[color]]
        tp = _match(pred, gt)
        assert tp / len(gt) >= 0.85 and tp / max(len(pred), 1) >= 0.85, (color, tp, len(gt), len(pred))
