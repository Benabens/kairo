# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow>=11.2", "numpy", "scipy"]
# ///
"""La déchirure : masque du trou + liseré (fibres, épaisseur, ombre) + bord bas déchiré.

Tout est seedé et pré-rendu à 2× (DPR 2). Sorties dans mockups/landing/assets/ :
- hole-mask.webp  : alpha = 1 dans le trou (composé en `exclude` sur le papier), bord multi-échelle.
- hole-rim.webp   : RGBA au-dessus du papier ET de la stèle : ombre portée du papier dans la cavité
                    (key light haut-gauche → ombre en bas-droite, donc visible le long des bords
                    haut et gauche), occlusion de contact, cœur de fibres claires, filaments
                    arrachés qui débordent dans le trou, trait d'épaisseur, léger galbe du papier.
- edge-mask.webp  : bande tuilable en x (bord bas du papier arraché), alpha = 1 sous la ligne.
- edge-rim.webp   : liseré du bord bas (mêmes ingrédients).

Géométrie du trou : silhouette de la stèle (asset étalonné) dilatée puis arrondie — le trou
encadre TOUTE la stèle avec marge — puis déformée par fBm (domaine déformé) + bruit crêté,
plus quelques fissures (le trou mord dans le papier) et langues (le papier avance dans le trou).
Rien de circulaire, rien de lisse : un trou arraché.

Le fichier .build/tear.json décrit la géométrie (boîte, position de l'image) pour hero.html.
"""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import distance_transform_edt, gaussian_filter, map_coordinates

from noise import fbm, noise_1d_periodic, ridged, smoothstep

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "mockups/landing/assets"
BUILD = Path(__file__).resolve().parent / ".build"
SEED = 7391

# Boîte du trou à 2× (CSS max 528×880 → ratio 0,6). L'image de la stèle = 84 % de la hauteur, centrée.
W, H = 1056, 1760
IMG_FRAC = 0.84

FIBER = np.array([0xF7, 0xF1, 0xE4], dtype=np.float64)
FIBER_HI = np.array([0xFF, 0xFB, 0xF1], dtype=np.float64)
SHADOW = np.array([0x02, 0x07, 0x1A], dtype=np.float64)
CURL_DARK = np.array([0x3A, 0x2E, 0x1E], dtype=np.float64)
CURL_LIGHT = np.array([0xFF, 0xF8, 0xEA], dtype=np.float64)
LIGHT = np.array([-1.0, -1.0]) / np.sqrt(2.0)  # vers la source (haut-gauche), coords écran


def sample_periodic(arr: np.ndarray, u: np.ndarray) -> np.ndarray:
    """Échantillonne un bruit 1D périodique (n valeurs sur un tour) en u ∈ [0,1)."""
    n = len(arr)
    pos = (u % 1.0) * n
    i0 = np.floor(pos).astype(int) % n
    i1 = (i0 + 1) % n
    t = pos - np.floor(pos)
    return arr[i0] * (1 - t) + arr[i1] * t


def noise_uv(u: np.ndarray, v: np.ndarray, cells_u: int, cells_v: int, rng: np.random.Generator) -> np.ndarray:
    """Bruit 2D fin dans des coordonnées (u périodique, v) — streaks de fibres à travers le bord."""
    grid = rng.uniform(0, 1, size=(cells_v + 2, cells_u))
    coords = np.array([np.clip(v, 0, cells_v + 1), (u % 1.0) * cells_u])
    return map_coordinates(grid, coords, order=1, mode="wrap")


def signed_distance(hole: np.ndarray) -> np.ndarray:
    """Distance signée (px) : > 0 dans le trou, < 0 dans le papier."""
    inside = distance_transform_edt(hole)
    outside = distance_transform_edt(~hole)
    return np.where(hole, inside - 0.5, -(outside - 0.5))


def draw_wedges(hole: np.ndarray, rng: np.random.Generator, center: tuple[float, float], n: int, into_paper: bool, length: tuple[float, float], width: tuple[float, float]) -> np.ndarray:
    """Fissures (into_paper=True : le trou mord dans le papier) ou langues (le papier avance dans le trou)."""
    h, w = hole.shape
    img = Image.fromarray(hole.astype(np.uint8) * 255)
    draw = ImageDraw.Draw(img)
    cx, cy = center
    angles = rng.uniform(0, 2 * np.pi, size=n)
    for a in angles:
        dx, dy = np.cos(a), np.sin(a)
        # marche le long du rayon jusqu'à sortir du trou
        r, p = 0.0, None
        while r < max(h, w):
            x, y = cx + dx * r, cy + dy * r
            if not (0 <= x < w and 0 <= y < h) or not hole[int(y), int(x)]:
                p = (x, y)
                break
            r += 1.0
        if p is None:
            continue
        L = rng.uniform(*length)
        wd = rng.uniform(*width)
        s = 1.0 if into_paper else -1.0
        px, py = -dy, dx  # perpendiculaire
        bend = rng.uniform(-0.35, 0.35)
        base = (p[0] - s * dx * 6, p[1] - s * dy * 6)
        mid = (p[0] + s * dx * L * 0.55 + px * bend * L * 0.25, p[1] + s * dy * L * 0.55 + py * bend * L * 0.25)
        tip = (p[0] + s * dx * L + px * bend * L * 0.5, p[1] + s * dy * L + py * bend * L * 0.5)
        poly = [
            (base[0] + px * wd, base[1] + py * wd),
            (mid[0] + px * wd * 0.45, mid[1] + py * wd * 0.45),
            tip,
            (mid[0] - px * wd * 0.45, mid[1] - py * wd * 0.45),
            (base[0] - px * wd, base[1] - py * wd),
        ]
        draw.polygon(poly, fill=255 if into_paper else 0)
    return np.asarray(img) > 127


def torn_field(base_hole: np.ndarray, rng: np.random.Generator, amp_lo: float, amp_hi: float, warp: float, period_lo: float) -> np.ndarray:
    """Déforme la frontière d'un trou : domaine déformé + fBm + bruit crêté. Retourne le champ (>0 = trou)."""
    h, w = base_hole.shape
    d0 = signed_distance(base_hole)
    wx = warp * fbm((h, w), period_lo * 0.8, rng, octaves=3)
    wy = warp * fbm((h, w), period_lo * 0.8, rng, octaves=3)
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float64)
    d = map_coordinates(d0, [yy + wy, xx + wx], order=1, mode="nearest")
    d += amp_lo * fbm((h, w), period_lo, rng, octaves=5, gain=0.55)
    d += amp_hi * (ridged((h, w), period_lo / 6, rng, octaves=3) * 2 - 1.0)
    return d


def rim_layers(d: np.ndarray, u: np.ndarray, rng: np.random.Generator, shadow_offset: tuple[float, float], shadow_sigma: float, core_w: tuple[float, float], fil_len: tuple[float, float], fil_cells: int, curl_w: float, hole_alpha: np.ndarray, periodic_x: bool = False) -> np.ndarray:
    """Compose le liseré RGBA (float 0..255 / 0..1) à partir de la distance signée d (>0 = trou)."""
    h, w = d.shape
    gy, gx = np.gradient(d)
    norm = np.hypot(gx, gy) + 1e-6
    nx, ny = gx / norm, gy / norm  # normale sortante (vers le trou)
    lit = np.clip(nx * LIGHT[0] + ny * LIGHT[1], -1, 1)  # > 0 : face tournée vers la lumière (bord bas-droit)
    dp = -d  # profondeur côté papier

    rgb = np.zeros((h, w, 3), dtype=np.float64)
    a = np.zeros((h, w), dtype=np.float64)

    def over(color: np.ndarray, alpha: np.ndarray) -> None:
        nonlocal rgb, a
        alpha = np.clip(alpha, 0, 1)
        out_a = alpha + a * (1 - alpha)
        rgb = (color * alpha[..., None] + rgb * (a * (1 - alpha))[..., None]) / np.maximum(out_a, 1e-6)[..., None]
        a = out_a

    mode = "wrap" if periodic_x else "nearest"
    # 1. Ombre portée du papier dans la cavité + occlusion de contact.
    paper = 1.0 - hole_alpha
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float64)
    shifted = map_coordinates(paper, [yy - shadow_offset[1], xx - shadow_offset[0]], order=1, mode=mode, cval=1.0)
    cast = gaussian_filter(shifted, shadow_sigma, mode=("nearest", "wrap") if periodic_x else "nearest")
    ao = 1.0 - smoothstep(0.0, 34.0, d)
    shadow_a = (1 - (1 - 0.66 * cast) * (1 - 0.34 * ao)) * hole_alpha
    over(SHADOW[None, None, :], shadow_a)

    # 2. Galbe du papier près du bord (côté papier) : lit → clair, ombre → sombre. Subtil.
    curl = (1.0 - smoothstep(0.0, curl_w, dp)) * (dp >= -0.5)
    over(CURL_DARK[None, None, :], curl * np.clip(-lit, 0, 1) ** 0.8 * 0.15 + curl * 0.035)
    over(CURL_LIGHT[None, None, :], curl * np.clip(lit, 0, 1) ** 0.8 * 0.14)

    # 3. Cœur de fibres claires (le papier arraché montre sa pâte) — largeur variable, texture fibreuse.
    n_core = noise_1d_periodic(4096, 40, rng, octaves=4)
    n_hf = noise_1d_periodic(4096, 220, rng, octaves=2)
    wc = core_w[0] + (core_w[1] - core_w[0]) * (0.5 + 0.5 * sample_periodic(n_core, u)) + 2.5 * sample_periodic(n_hf, u)
    streak = noise_uv(u, dp / 5.0, 1800, 12, rng)
    core = (1.0 - smoothstep(0.3 * wc, wc, dp)) * (dp >= -0.6) * (0.72 + 0.28 * streak)
    core_col = FIBER[None, None, :] * (0.93 + 0.07 * streak[..., None]) + 10.0 * np.clip(lit, 0, 1)[..., None]
    over(np.clip(core_col, 0, 255), core)

    # 4. Filaments arrachés qui débordent dans le trou (repérés depuis le pied de la normale).
    n_len = noise_1d_periodic(4096, 60, rng, octaves=3)
    n_fil = noise_1d_periodic(8192, fil_cells, rng, octaves=2, gain=0.35)
    foot_x = xx - d * nx
    foot_y = yy - d * ny
    if periodic_x:
        u_foot = (foot_x / w) % 1.0
    else:
        cx, cy = w / 2, h / 2
        u_foot = (np.arctan2(foot_y - cy, foot_x - cx) / (2 * np.pi)) % 1.0
    Lf = fil_len[0] + (fil_len[1] - fil_len[0]) * (0.5 + 0.5 * sample_periodic(n_len, u_foot))
    gate = smoothstep(0.58, 0.78, sample_periodic(n_fil, u_foot) * 0.5 + 0.5)
    fil = gate * np.clip(1.0 - d / Lf, 0, 1) ** 1.3 * (d > -0.5) * 0.92
    over(FIBER[None, None, :], fil)

    # 5. Trait d'épaisseur : tranche claire côté lumière, sombre côté ombre.
    line = np.clip(1.0 - np.abs(d) / 2.4, 0, 1)
    over(FIBER_HI[None, None, :], line * smoothstep(0.0, 0.45, lit) * 0.9)
    over(CURL_DARK[None, None, :], line * smoothstep(0.0, 0.45, -lit) * 0.55)

    out = np.zeros((h, w, 4), dtype=np.float64)
    out[..., :3] = rgb
    out[..., 3] = a * 255
    return out


def build_hole() -> dict:
    rng = np.random.default_rng(SEED)
    stele = Image.open(BUILD / "stele-2x.png").convert("RGB")
    ih = round(H * IMG_FRAC)
    iw = round(stele.width * ih / stele.height)
    stele = stele.resize((iw, ih), Image.Resampling.LANCZOS)
    ix, iy = (W - iw) // 2, (H - ih) // 2
    canvas = np.zeros((H, W, 3), dtype=np.float64)
    canvas[...] = np.array([0x04, 0x12, 0x3F])
    canvas[iy : iy + ih, ix : ix + iw] = np.asarray(stele).astype(np.float64)
    sil = np.abs(canvas - np.array([0x04, 0x12, 0x3F])[None, None, :]).max(axis=2) > 8
    ys, xs = np.where(sil)
    sil_bbox = [int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1]

    # Forme de base : silhouette dilatée puis arrondie.
    dil = distance_transform_edt(~sil) < 76
    base = gaussian_filter(dil.astype(np.float64), 48) > 0.5
    d = torn_field(base, rng, amp_lo=34.0, amp_hi=11.0, warp=26.0, period_lo=300.0)
    hole = d > 0
    cy_, cx_ = [float(v) for v in np.argwhere(hole).mean(axis=0)]
    hole = draw_wedges(hole, rng, (cx_, cy_), n=6, into_paper=True, length=(34, 78), width=(4.5, 7.5))
    hole = draw_wedges(hole, rng, (cx_, cy_), n=3, into_paper=False, length=(22, 46), width=(7, 12))
    hole = gaussian_filter(hole.astype(np.float64), 0.9) > 0.5  # ébarbe les escaliers
    dist = signed_distance(hole)
    hole_alpha = smoothstep(-0.8, 0.8, dist)

    # Marge : distance minimale silhouette → bord du trou (doit rester > 0, et confortable).
    dist_sil = dist[sil]
    margin = float(dist_sil.min())
    # Bord de boîte : le trou (+ liseré) doit rester dans la boîte.
    bord = max(float(hole_alpha[0].max()), float(hole_alpha[-1].max()), float(hole_alpha[:, 0].max()), float(hole_alpha[:, -1].max()))

    yy, xx = np.mgrid[0:H, 0:W].astype(np.float64)
    u = (np.arctan2(yy - cy_, xx - cx_) / (2 * np.pi)) % 1.0
    rim = rim_layers(dist, u, rng, shadow_offset=(22.0, 30.0), shadow_sigma=17.0, core_w=(5.0, 16.0), fil_len=(4.0, 24.0), fil_cells=900, curl_w=44.0, hole_alpha=hole_alpha)

    mask = np.zeros((H, W, 4), dtype=np.uint8)
    mask[..., :3] = 255
    mask[..., 3] = (hole_alpha * 255).round().astype(np.uint8)
    Image.fromarray(mask, "RGBA").save(OUT / "hole-mask.webp", "WEBP", lossless=True, method=6)
    Image.fromarray(np.clip(rim, 0, 255).round().astype(np.uint8), "RGBA").save(OUT / "hole-rim.webp", "WEBP", quality=82, method=6)

    # Aperçu composite (papier plat sand + trou + stèle + liseré).
    sand = np.array([0xE7, 0xD8, 0xBC], dtype=np.float64)
    comp = canvas * hole_alpha[..., None] + sand[None, None, :] * (1 - hole_alpha[..., None])
    ra = rim[..., 3:4] / 255.0
    comp = rim[..., :3] * ra + comp * (1 - ra)
    Image.fromarray(np.clip(comp, 0, 255).round().astype(np.uint8), "RGB").save(BUILD / "hole-preview.png")
    ys, xs = np.where(hole)
    meta = {
        "box": [W, H],
        "img": {"x": ix, "y": iy, "w": iw, "h": ih, "frac": IMG_FRAC},
        "stele_bbox": sil_bbox,
        "hole_bbox": [int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1],
        "min_margin_px": round(margin, 1),
        "box_edge_alpha": bord,
        "bytes": {p: (OUT / p).stat().st_size for p in ("hole-mask.webp", "hole-rim.webp")},
    }
    return meta


def build_edge() -> dict:
    rng = np.random.default_rng(SEED + 100)
    EW, EH = 4096, 320  # 2× → 2048×160 CSS, tuile en x
    pad = 256
    W2 = EW + 2 * pad
    x = np.arange(EW)
    line = 190 + 34 * noise_1d_periodic(EW, 14, rng, octaves=5, gain=0.55) + 7 * (noise_1d_periodic(EW, 300, rng, octaves=2) ** 2 * 2 - 1)
    line_p = np.concatenate([line[-pad:], line, line[:pad]])
    yy, xx = np.mgrid[0:EH, 0:W2].astype(np.float64)
    base = yy > line_p[None, :]
    d = torn_field(base, rng, amp_lo=9.0, amp_hi=5.0, warp=10.0, period_lo=120.0)
    hole = d > 0
    hole[:8, :] = False
    hole[-8:, :] = True
    # Fissures / langues le long de la ligne.
    img = Image.fromarray(hole.astype(np.uint8) * 255)
    draw = ImageDraw.Draw(img)
    for _ in range(26):
        px_ = rng.uniform(pad, pad + EW)
        col = int(px_) % W2
        ys_ = np.where(hole[:, col])[0]
        py_ = float(ys_.min()) if len(ys_) else 200.0
        into_paper = rng.uniform() < 0.6
        L = rng.uniform(16, 44) if into_paper else rng.uniform(12, 30)
        wd = rng.uniform(3, 6) if into_paper else rng.uniform(5, 10)
        s = -1.0 if into_paper else 1.0
        lean = rng.uniform(-0.5, 0.5)
        tip = (px_ + lean * L, py_ + s * L)
        poly = [(px_ - wd, py_ - s * 5), (tip[0], tip[1]), (px_ + wd, py_ - s * 5)]
        draw.polygon(poly, fill=255 if into_paper else 0)
    hole = np.asarray(img) > 127
    hole = gaussian_filter(hole.astype(np.float64), 0.9) > 0.5
    dist = signed_distance(hole)
    hole_alpha = smoothstep(-0.8, 0.8, dist)
    u = (xx / EW) % 1.0
    rim = rim_layers(dist, u, rng, shadow_offset=(18.0, 26.0), shadow_sigma=14.0, core_w=(4.0, 13.0), fil_len=(4.0, 20.0), fil_cells=2600, curl_w=36.0, hole_alpha=hole_alpha, periodic_x=False)
    # Recadrage (on enlève le padding périodique).
    hole_alpha = hole_alpha[:, pad : pad + EW]
    rim = rim[:, pad : pad + EW]
    mask = np.zeros((EH, EW, 4), dtype=np.uint8)
    mask[..., :3] = 255
    mask[..., 3] = (hole_alpha * 255).round().astype(np.uint8)
    Image.fromarray(mask, "RGBA").save(OUT / "edge-mask.webp", "WEBP", lossless=True, method=6)
    Image.fromarray(np.clip(rim, 0, 255).round().astype(np.uint8), "RGBA").save(OUT / "edge-rim.webp", "WEBP", quality=82, method=6)
    sand = np.array([0xE7, 0xD8, 0xBC], dtype=np.float64)
    navy = np.array([0x04, 0x12, 0x3F], dtype=np.float64)
    comp = navy[None, None, :] * hole_alpha[..., None] + sand[None, None, :] * (1 - hole_alpha[..., None])
    ra = rim[..., 3:4] / 255.0
    comp = rim[..., :3] * ra + comp * (1 - ra)
    Image.fromarray(np.clip(comp, 0, 255).round().astype(np.uint8), "RGB").crop((0, 0, 1400, EH)).save(BUILD / "edge-preview.png")
    seam = float(np.abs(hole_alpha[:, 0] - hole_alpha[:, -1]).max())
    return {"size": [EW, EH], "line_range": [float(line.min()), float(line.max())], "seam_alpha_delta": seam, "bytes": {p: (OUT / p).stat().st_size for p in ("edge-mask.webp", "edge-rim.webp")}}


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    BUILD.mkdir(parents=True, exist_ok=True)
    meta = {"hole": build_hole(), "edge": build_edge()}
    (BUILD / "tear.json").write_text(json.dumps(meta, indent=2))
    print(json.dumps(meta, indent=2))


if __name__ == "__main__":
    main()
