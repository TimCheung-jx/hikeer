#!/usr/bin/env python3
"""
首页等高线暗纹
==============

从产品自己的 DEM 数据生成背景纹理。

── 为什么上次失败 ──

第一次做的时候我把失败归因于"山体尺度太大"，那是错的。
真正的数字是：原始网格 22×26，**相邻格平均高差 417m**，
而我用了 200m 等高距 —— 等于每个格子摊不到一条线，
抽出来自然是一块块色斑，不是等高线。

修正是两步：
  ① 双三次插值到 8 倍（176×208），相邻格差降到 ~49m
  ② 等高距取 50m —— 略大于插值后的格差，密度正好

── 为什么出 PNG 而不是 SVG ──

91 条等高线、上百万个线段端点，写成 SVG 接近 1MB。
栅格化之后是一张灰度+透明通道的 PNG，几十 KB，而且用 3 倍超采样
拿到比 SVG 描边更干净的抗锯齿。

用法：
    python3 scripts/make-contour-texture.py

产物：public/contour-texture.png（已提交，构建时不依赖 Python）
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "contour-texture.png"

# ── 可调参数 ──
UPSCALE = 8          # 双三次插值倍数
INTERVAL = 50        # 等高距（米）
SS = 3               # 光栅化超采样倍数
OUT_W = 1280         # 输出宽度（像素）。纹理是低对比度的，略软看不出来，
                     # 但体积对首屏影响很大 —— 2200px 时是 564KB
CROP_ASPECT = 16 / 9  # 裁成横构图，铺满视口时不需要平铺


def gaussian_blur(arr: np.ndarray, sigma: float) -> np.ndarray:
    """
    可分离高斯卷积。

    PIL 的 GaussianBlur 不接受 F（float32）模式，而把 DEM 转成 8 位会丢掉
    4548m 高程的精度（每级约 18m，已经和 50m 等高距同一个量级）。
    所以自己做 —— 网格才 176×208，两趟一维卷积，毫秒级。
    """
    radius = max(1, int(round(3 * sigma)))
    x = np.arange(-radius, radius + 1)
    k = np.exp(-(x**2) / (2 * sigma**2))
    k /= k.sum()
    out = np.apply_along_axis(lambda m: np.convolve(m, k, mode="same"), 0, arr)
    out = np.apply_along_axis(lambda m: np.convolve(m, k, mode="same"), 1, out)
    return out


def marching_squares(grid: np.ndarray, level: float) -> np.ndarray:
    """矢量化 marching squares。返回 (N, 4) 的线段数组 [x1, y1, x2, y2]。"""
    a = grid[:-1, :-1]
    b = grid[:-1, 1:]
    c = grid[1:, 1:]
    d = grid[1:, :-1]

    def interp(v1: np.ndarray, v2: np.ndarray) -> np.ndarray:
        dv = v2 - v1
        safe = np.where(np.abs(dv) < 1e-12, 1.0, dv)
        return np.clip((level - v1) / safe, 0.0, 1.0)

    ny, nx = grid.shape
    X = np.arange(nx - 1)[None, :].astype(np.float64)
    Y = np.arange(ny - 1)[:, None].astype(np.float64)

    t_top = interp(a, b)
    t_right = interp(b, c)
    t_bottom = interp(d, c)
    t_left = interp(a, d)

    # X 是 (1, nx-1)、Y 是 (ny-1, 1)，必须都广播到单元格形状 (ny-1, nx-1)，
    # 否则 p[0] 和 p[1] 形状不一致，后面的布尔索引会对不上
    shape = t_top.shape
    Xf = np.broadcast_to(X, shape)
    Yf = np.broadcast_to(Y, shape)

    p_top = (X + t_top, Yf)
    p_right = (Xf + 1.0, Y + t_right)
    p_bottom = (X + t_bottom, Yf + 1.0)
    p_left = (Xf, Y + t_left)

    idx = (
        ((a > level).astype(np.uint8) << 3)
        | ((b > level).astype(np.uint8) << 2)
        | ((c > level).astype(np.uint8) << 1)
        | (d > level).astype(np.uint8)
    )

    out: list[np.ndarray] = []

    def emit(mask: np.ndarray, p, q) -> None:
        if not mask.any():
            return
        out.append(
            np.stack([p[0][mask], p[1][mask], q[0][mask], q[1][mask]], axis=1)
        )

    def m(v: int) -> np.ndarray:
        return idx == v

    # 16 种情形的连接方式。5 和 10 是鞍点，拆成两段
    emit(m(1) | m(14), p_left, p_bottom)
    emit(m(2) | m(13), p_bottom, p_right)
    emit(m(3) | m(12), p_left, p_right)
    emit(m(4) | m(11), p_top, p_right)
    emit(m(6) | m(9), p_top, p_bottom)
    emit(m(7) | m(8), p_left, p_top)
    emit(m(5), p_left, p_top)
    emit(m(5), p_bottom, p_right)
    emit(m(10), p_left, p_bottom)
    emit(m(10), p_top, p_right)

    return np.concatenate(out, axis=0) if out else np.zeros((0, 4))


def pick_route() -> dict:
    """挑高差最大的一条 —— 等高线层次最好看。"""
    best = None
    for f in sorted((ROOT / "data" / "routes").glob("*.json")):
        d = json.loads(f.read_text())
        t = (d.get("geometry") or {}).get("terrain")
        if not t or not t.get("alts"):
            continue
        relief = max(t["alts"]) - min(t["alts"])
        if best is None or relief > best[0]:
            best = (relief, d["name"], t)
    if best is None:
        sys.exit("没有可用的地形网格。先运行 collect-geometry.ts --write")
    return {"name": best[1], "relief": best[0], "terrain": best[2]}


def crop_landscape(grid: np.ndarray) -> np.ndarray:
    """
    裁成横构图。

    网格是竖构图（22×26），而视口是横的。直接拉伸会变形，
    所以取一条横带 —— 顺便可以挑起伏最丰富的那条。
    """
    ny, nx = grid.shape
    band = max(1, int(round(nx / CROP_ASPECT)))
    if band >= ny:
        return grid
    # 用滑动窗口找起伏最大的横带：标准差大 = 有沟有脊
    best_y, best_score = 0, -1.0
    for y in range(0, ny - band + 1):
        score = float(grid[y : y + band].std())
        if score > best_score:
            best_score, best_y = score, y
    return grid[best_y : best_y + band]


def main() -> None:
    info = pick_route()
    t = info["terrain"]
    nx, ny, alts = t["nx"], t["ny"], t["alts"]

    grid = np.array(alts, dtype=np.float64).reshape(ny, nx)
    print(f"  数据源 {info['name']}  {nx}×{ny}  高差 {info['relief']:.0f}m")

    # ① 插值放大
    up = np.array(
        Image.fromarray(grid.astype(np.float32)).resize(
            (nx * UPSCALE, ny * UPSCALE), Image.BICUBIC
        ),
        dtype=np.float64,
    )

    # ①b 高斯平滑
    #     双三次插值在每个原始格子的边界处二阶导不连续，密集等高线会把它
    #     显形成一个个矩形色斑（原 22×26 网格在成图上正好是 100px 一格）。
    #     轻度模糊把这种不连续抹掉，地形走向不受影响。
    up = gaussian_blur(up, sigma=2.6)

    # ② 裁成横构图
    up = crop_landscape(up)
    gy, gx = up.shape
    print(f"  插值 {nx * UPSCALE}×{ny * UPSCALE} → 裁剪 {gx}×{gy}（横构图）")

    d_cell = float(np.abs(np.diff(up, axis=0)).mean())
    print(f"  插值后相邻格平均高差 {d_cell:.1f}m → 等高距 {INTERVAL}m")

    lo, hi = float(up.min()), float(up.max())
    levels = np.arange(
        np.ceil(lo / INTERVAL) * INTERVAL, hi, INTERVAL
    )
    print(f"  高程 {lo:.0f}~{hi:.0f}m，共 {len(levels)} 条等高线")

    # ③ 光栅化。先在 SS 倍画布上画，再一次降采样得到抗锯齿
    W = OUT_W * SS
    H = int(round(W * gy / gx))
    img = Image.new("L", (W, H), 0)
    from PIL import ImageDraw

    draw = ImageDraw.Draw(img)
    sx, sy = W / gx, H / gy

    total = 0
    for lv in levels:
        segs = marching_squares(up, float(lv))
        if len(segs) == 0:
            continue
        total += len(segs)
        # 线宽恒定。之前让高处线更粗"避免糊成一片"，结果密集处直接连成灰块 ——
        # 等高线图的美感来自线的均匀，不是来自粗细变化
        width = max(1, int(round(SS * 0.85)))
        pts = np.stack(
            [segs[:, 0] * sx, segs[:, 1] * sy, segs[:, 2] * sx, segs[:, 3] * sy], axis=1
        )
        for x1, y1, x2, y2 in pts:
            draw.line([(x1, y1), (x2, y2)], fill=255, width=max(1, width))

    print(f"  线段总数 {total:,}")

    # ④ 降采样
    img = img.resize((OUT_W, int(round(OUT_W * gy / gx))), Image.LANCZOS)

    # ⑤ 边缘淡出到白（白 = multiply 下无效果，所以淡出即"消失"）
    a = np.asarray(img, dtype=np.float32) / 255.0
    h, w = a.shape
    yy = np.linspace(0, 1, h)[:, None]
    xx = np.linspace(0, 1, w)[None, :]
    fx = np.clip(np.minimum(xx, 1 - xx) / 0.10, 0, 1)
    fy = np.clip(np.minimum(yy, 1 - yy) / 0.10, 0, 1)
    fade = fx * fy

    # 线是深色（0），底是白（255）。淡出就是往白色插值
    gray = 255 - (255 - a * 255) * fade
    gray = np.clip(gray, 0, 255)

    # 量化到 24 级灰阶。抗锯齿的细线会产生几千种灰值，压不动；
    # 24 级足够表现线条，体积能降一个量级
    q = (np.round(gray / 255 * 12) / 12 * 255).astype(np.uint8)
    out_img = Image.fromarray(q, "L")

    # 转成带调色板的 PNG，进一步压
    out_img.convert("P", palette=Image.ADAPTIVE, colors=12).save(OUT, optimize=True)

    kb = OUT.stat().st_size / 1024
    print(f"  → public/contour-texture.png  {OUT_W}×{h}  灰度12级  {kb:.0f} KB")


if __name__ == "__main__":
    main()
