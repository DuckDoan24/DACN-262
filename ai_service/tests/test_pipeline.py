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


def test_larger_spots_detected_by_multiscale(cfg, tmp_path):
    """Đốm lớn (63x/100x, sigma ~3px) vẫn phải được phát hiện nhờ LoG đa tỉ lệ."""
    chans, nuclei, truth = make_fish(seed=21, spot_sigma=3.2, spot_amp=0.5)
    path = tmp_path / "big_spots.tiff"
    save_tiff(path, chans)
    result = run_pipeline(1, path, cfg)
    for color in ("red", "green"):
        pred = [(s["position"]["x"], s["position"]["y"]) for s in result["spots"] if s["color"] == color]
        gt = [(x, y) for x, y, _ in truth[color]]
        tp = _match(pred, gt, tol=4.0)
        assert tp / len(gt) >= 0.9 and tp / max(len(pred), 1) >= 0.9, (color, tp, len(gt), len(pred))


def test_summary_has_spot_diagnostics(cfg, tmp_path):
    chans, _, _ = make_fish()
    path = tmp_path / "a.tiff"
    save_tiff(path, chans)
    diag = run_pipeline(1, path, cfg)["summary"]["spot_detection"]
    assert set(diag) == {"green", "red"}
    assert {"threshold", "noise_mad", "candidates_in_nuclei", "candidates_outside_nuclei"} <= set(diag["red"])


def test_diagnose_cli_explains_missing_spots(tmp_path, capsys):
    """Ảnh chỉ có DAPI + kênh đỏ/xanh phẳng: công cụ phải nói rõ là không có tín hiệu."""
    import json
    from app import diagnose

    chans, _, _ = make_fish()
    flat = {"dapi": chans["dapi"], "red": np.full_like(chans["red"], 800), "green": np.full_like(chans["green"], 800)}
    path = tmp_path / "flat.tiff"
    save_tiff(path, flat)
    diagnose.main([str(path), "--out", str(tmp_path / "o.png")])
    report = json.loads(capsys.readouterr().out)
    assert (tmp_path / "o.png").is_file()
    assert report["spots_found"] == {"green": 0, "red": 0}
    assert any("phẳng" in h for h in report["hints"])


# --------------------------------------------------------------------------- Z-stack
def _blurred_stack(chans, n=9, best=4):
    """DAPI: lát `best` nét, càng xa càng nhòe + tối; kênh đỏ/xanh giữ nguyên ở lát `best`."""
    import cv2
    stack = []
    for z in range(n):
        d = abs(z - best)
        img = chans["dapi"].astype(np.float32)
        if d:
            img = cv2.GaussianBlur(img, (0, 0), 6 * d) * (1 - 0.07 * d)
        stack.append(img.astype(np.uint16))
    return np.stack(stack)


def test_untagged_multipage_tiff_is_zstack_not_first_plane(cfg, tmp_path):
    """Regression: TIFF nhiều trang không metadata (trục 'I') từng bị lấy đúng lát đầu (nhòe) thay vì dồn Z."""
    import tifffile
    chans, nuclei, _ = make_fish()
    path = tmp_path / "stack.tif"
    tifffile.imwrite(str(path), _blurred_stack(chans, best=4)[::-1][::-1])  # lát 0 nhòe nhất
    result = run_pipeline(1, path, cfg)
    assert result["summary"]["z_planes"] == 9 and result["summary"]["channels"] == ["dapi"]
    assert abs(result["summary"]["total_cells"] - len(nuclei)) <= 1


def test_zstack_modes_and_invalid_mode(cfg, tmp_path):
    import dataclasses
    import tifffile
    from app.imaging import ImageError, load_channels
    chans, nuclei, _ = make_fish()
    path = tmp_path / "stack.tif"
    tifffile.imwrite(str(path), _blurred_stack(chans, best=4))
    for mode in ("max", "focus", "mean"):
        r = run_pipeline(1, path, dataclasses.replace(cfg, zstack_mode=mode))
        assert r["summary"]["zstack_mode"] == mode
        assert abs(r["summary"]["total_cells"] - len(nuclei)) <= 1, mode
    # focus phải chọn đúng lát nét nhất (lát 4)
    ch = load_channels(path, cfg.channel_order, 10**8, "focus")
    assert np.array_equal(ch.raw["dapi"], chans["dapi"].astype(np.float32))
    with pytest.raises(ImageError):
        load_channels(path, cfg.channel_order, 10**8, "bogus")


def test_few_untagged_pages_are_channels_not_zstack(cfg, tmp_path):
    import tifffile
    chans, nuclei, truth = make_fish()
    path = tmp_path / "three_pages.tif"
    tifffile.imwrite(str(path), np.stack([chans["dapi"], chans["green"], chans["red"]]), photometric="minisblack")  # 3 trang xám, không metadata
    r = run_pipeline(1, path, cfg)
    assert r["summary"]["channels"] == ["dapi", "green", "red"] and r["summary"]["z_planes"] == 1
    assert r["summary"]["spots_by_color"]["red"] > 0 and r["summary"]["spots_by_color"]["green"] > 0


def test_zstack_with_channels_ZCYX(cfg, tmp_path):
    import tifffile
    chans, nuclei, truth = make_fish()
    zs = []
    for z in range(6):
        k = 1.0 if z == 3 else 0.3  # tín hiệu chỉ đủ sáng ở lát 3
        zs.append(np.stack([chans["dapi"], (chans["green"] * k).astype(np.uint16), (chans["red"] * k).astype(np.uint16)]))
    path = tmp_path / "zc.tif"
    tifffile.imwrite(str(path), np.stack(zs), metadata={"axes": "ZCYX"})
    r = run_pipeline(1, path, cfg)
    assert r["summary"]["z_planes"] == 6 and r["summary"]["channels"] == ["dapi", "green", "red"]
    assert r["summary"]["spots_by_color"]["red"] >= 0.9 * len(truth["red"])
