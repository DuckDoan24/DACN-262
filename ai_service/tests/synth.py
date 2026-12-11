"""Sinh ảnh FISH tổng hợp có ground truth để kiểm thử."""
import numpy as np
import cv2


def make_fish(size=512, seed=0, spots_per_nucleus=(2, 3), noise=0.015, spot_amp=0.8, uneven_bg=0.0, spot_sigma=1.6):
    rng = np.random.default_rng(seed)
    h = w = size
    dapi = np.zeros((h, w), np.float32)
    nuclei = []  # (cx, cy, r)
    # 6 nhân tách rời, 1 cặp dính nhau, 1 nhân chạm mép
    centers = [(90, 90), (230, 80), (380, 100), (100, 250), (260, 260), (420, 270)]
    for cx, cy in centers:
        nuclei.append((cx, cy, 32))
    nuclei += [(120, 410, 30), (165, 410, 30)]     # cặp dính (khoảng cách 45 < 2r)
    nuclei.append((330, 20, 30))                   # chạm mép trên
    yy, xx = np.mgrid[0:h, 0:w]
    for cx, cy, r in nuclei:
        dapi += 0.7 * (((xx - cx) ** 2 + (yy - cy) ** 2) <= r * r)
    dapi = cv2.GaussianBlur(dapi, (0, 0), 1.5)
    dapi += rng.normal(0.03, 0.02, dapi.shape).astype(np.float32)

    red = rng.normal(0.04, noise, (h, w)).astype(np.float32)
    green = rng.normal(0.04, noise, (h, w)).astype(np.float32)
    if uneven_bg:  # nền sáng dần theo đường chéo, ở cả 3 kênh
        ramp = (xx + yy) / (2.0 * size) * uneven_bg
        dapi += ramp; red += ramp; green += ramp
    truth = {"red": [], "green": []}
    for i, (cx, cy, r) in enumerate(nuclei):
        for color, arr in (("red", red), ("green", green)):
            n = int(rng.integers(spots_per_nucleus[0], spots_per_nucleus[1] + 1))
            placed = []
            while len(placed) < n:
                ang, rad = rng.uniform(0, 2 * np.pi), rng.uniform(0, r - 8)
                x, y = cx + rad * np.cos(ang), cy + rad * np.sin(ang)
                if not (4 < x < w - 4 and 4 < y < h - 4):
                    continue
                if any((x - px) ** 2 + (y - py) ** 2 < 12 ** 2 for px, py in placed):
                    continue
                placed.append((x, y))
            for x, y in placed:
                arr += spot_amp * np.exp(-((xx - x) ** 2 + (yy - y) ** 2) / (2 * spot_sigma ** 2))
                truth[color].append((x, y, i))
    to16 = lambda a: (np.clip(a, 0, 1) * 65535).astype(np.uint16)
    return {"dapi": to16(dapi), "red": to16(red), "green": to16(green)}, nuclei, truth


def save_tiff(path, chans, order=("dapi", "green", "red")):
    import tifffile
    tifffile.imwrite(str(path), np.stack([chans[c] for c in order]), photometric="minisblack", metadata={"axes": "CYX"})


def save_png_rgb(path, chans):
    to8 = lambda a: (a >> 8).astype(np.uint8)
    rgb = np.dstack([to8(chans["red"]), to8(chans["green"]), to8(chans["dapi"])])
    cv2.imwrite(str(path), rgb[:, :, ::-1])
