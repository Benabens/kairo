# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow>=11.2", "numpy", "scipy"]
# ///
"""La déchirure : masque du trou + liseré (fibres, épaisseur, ombre) + bord bas déchiré.

Tout est seedé et pré-rendu à 2× (DPR 2). Sorties dans mockups/landing/assets/ :
- hole-mask.webp : alpha = 1 dans le trou (masque de la cavité posée SUR le papier), 1056×1760.
- hole-rim.webp  : RGBA posé au-dessus de la cavité ET du papier : ombre portée du papier dans la
                   cavité (key light haut-gauche → l'ombre tombe le long des bords haut et gauche),
                   occlusion de contact, cœur de fibres claires (la pâte du papier arraché, largeur
                   très variable), duvet et touffes de fibres discrètes qui débordent dans le trou,
                   tranche d'épaisseur, léger galbe du papier.
- edge-mask.webp : bande tuilable en x (bord bas du papier arraché), alpha = 1 AU-DESSUS de la ligne
                   (= papier ; masque d'union avec un dégradé plein dans hero.html), 4096×320 → 2048×160 CSS.
- edge-rim.webp  : liseré du bord bas (mêmes ingrédients).

Géométrie : polygone de base à ~18 sommets autour de la silhouette de la stèle (rayons dilatés,
irréguliers) puis DÉPLACEMENT DE MILIEU récursif (fractal, anguleux à toutes les échelles, avec
accrocs aléatoires) + quelques fissures triangulaires qui mordent dans le papier. Le résultat est
réparé pour ne jamais approcher la stèle à moins de MARGIN_KEEP px : le trou encadre TOUTE la
stèle. Rien de circulaire, rien de lissé : un trou arraché.

Le fichier .build/tear.json décrit la géométrie (boîtes, marge minimale, poids) pour hero.html
et pour le script de vérification.
"""

from __future__ import annotations

import json
import math
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import distance_transform_edt, gaussian_filter, map_coordinates

from noise import noise_1d_periodic, smoothstep

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "mockups/landing/assets"
BUILD = Path(__file__).resolve().parent / ".build"
SEED = 7391

# Boîte du trou à 2× (CSS max 528×880 → ratio 0,6). L'image de la stèle = 84 % de la hauteur, centrée.
W, H = 1056, 1760
IMG_FRAC = 0.84
SS = 4  # sur-échantillonnage pour tramer les polygones (anti-crénelage)
MARGIN_DIL = 72  # dilatation de la silhouette → rayon de base du polygone (px @2×)
MARGIN_KEEP = 40  # zone protégée : le bord du trou ne s'approche jamais autant de la stèle (px @2×)

NAVY = np.array([0x04, 0x12, 0x3F], dtype=np.float64)
SAND = np.array([0xE7, 0xD8, 0xBC], dtype=np.float64)
FIBER = np.array([0xF7, 0xF1, 0xE4], dtype=np.float64)
FIBER_HI = np.array([0xFF, 0xFB, 0xF1], dtype=np.float64)
FIBER_SAND = np.array([0xEF, 0xE3, 0xCB], dtype=np.float64)
SHADOW = np.array([0x02, 0x07, 0x1A], dtype=np.float64)
CURL_DARK = np.array([0x3A, 0x2E, 0x1E], dtype=np.float64)
CURL_LIGHT = np.array([0xFF, 0xF8, 0xEA], dtype=np.float64)
LIGHT = np.array([-1.0, -1.0]) / math.sqrt(2.0)  # vers la source (haut-gauche), coords écran


# ----------------------------------------------------------------------------- géométrie


def sample_periodic(arr: np.ndarray, u: np.ndarray) -> np.ndarray:
    n = len(arr)
    pos = (u % 1.0) * n
    i0 = np.floor(pos).astype(int) % n
    i1 = (i0 + 1) % n
    t = pos - np.floor(pos)
    return arr[i0] * (1 - t) + arr[i1] * t


def signed_distance(hole: np.ndarray) -> np.ndarray:
    """Distance signée (px) : > 0 dans le trou, < 0 dans le papier."""
    inside = distance_transform_edt(hole)
    outside = distance_transform_edt(~hole)
    return np.where(hole, inside - 0.5, -(outside - 0.5))


def ray_radius(mask: np.ndarray, center: tuple[float, float], thetas: np.ndarray, rmax: float) -> np.ndarray:
    """Pour chaque angle, la plus grande distance r telle que (cx + r cosθ, cy + r sinθ) ∈ mask."""
    h, w = mask.shape
    rs = np.arange(0, rmax, 1.0)
    out = np.zeros(len(thetas))
    for i, th in enumerate(thetas):
        xs = center[0] + rs * math.cos(th)
        ys = center[1] + rs * math.sin(th)
        ok = (xs >= 0) & (xs < w) & (ys >= 0) & (ys < h)
        vals = np.zeros(len(rs), dtype=bool)
        vals[ok] = mask[ys[ok].astype(int), xs[ok].astype(int)]
        idx = np.where(vals)[0]
        out[i] = rs[idx.max()] if len(idx) else 0.0
    return out


def midpoint_displace(pts: np.ndarray, rng: np.random.Generator, closed: bool, min_seg: float = 3.0, sigmas=(0.14, 0.13, 0.12, 0.11, 0.11, 0.13, 0.16, 0.18), jag_p: float = 0.04, jag_levels=(1, 2, 3)) -> np.ndarray:
    """Déplacement de milieu fractal : chaque segment est cassé en son milieu, décalé le long de
    sa normale d'une quantité ∝ sa longueur (rugosité par niveau : sage aux grandes échelles → les
    grandes déchirures restent des rips presque droits, plus rugueux aux échelles fines), avec de
    rares accrocs ×2–3 aux échelles moyennes (les crans d'une déchirure à la main)."""
    pts = np.asarray(pts, dtype=np.float64)
    for lvl, sigma in enumerate(sigmas):
        n = len(pts)
        segs = n if closed else n - 1
        seg_len = np.linalg.norm(pts[(np.arange(segs) + 1) % n] - pts[np.arange(segs)], axis=1)
        if seg_len.max() < min_seg:
            break
        new = []
        for i in range(segs):
            p, q = pts[i], pts[(i + 1) % n]
            new.append(p)
            seg = q - p
            L = np.linalg.norm(seg)
            if L < min_seg:
                continue
            nrm = np.array([-seg[1], seg[0]]) / L
            disp = rng.normal(0.0, sigma) * L
            if lvl in jag_levels and rng.uniform() < jag_p:
                disp *= rng.uniform(2.0, 3.2)
            new.append((p + q) / 2 + nrm * disp)
        if not closed:
            new.append(pts[-1])
        pts = np.array(new)
    return pts


def rasterize_polygons(shape: tuple[int, int], polys: list[np.ndarray], ss: int = SS) -> np.ndarray:
    """Union de polygones tramée avec sur-échantillonnage → alpha float [0, 1]."""
    h, w = shape
    img = Image.new("L", (w * ss, h * ss), 0)
    draw = ImageDraw.Draw(img)
    for poly in polys:
        draw.polygon([(float(x) * ss, float(y) * ss) for x, y in poly], fill=255)
    img = img.resize((w, h), Image.Resampling.BOX)
    return np.asarray(img).astype(np.float64) / 255.0


def repair_outside(pts: np.ndarray, protected: np.ndarray, center: tuple[float, float], rng: np.random.Generator) -> tuple[np.ndarray, int]:
    """Pousse radialement (depuis le centre) tout sommet tombé dans la zone protégée jusqu'à en sortir,
    d'une marge supplémentaire qui varie doucement le long du contour (ni arc lisse, ni dents de scie)."""
    h, w = protected.shape
    dist_out = distance_transform_edt(~protected)  # 0 dans la zone protégée, distance dehors
    moved = 0
    out = pts.copy()
    n = len(pts)
    extras = 3.0 + 14.0 * (0.5 + 0.5 * noise_1d_periodic(n, 24, rng, octaves=2))
    for i, (x, y) in enumerate(pts):
        extra = float(extras[i])
        xi, yi = int(np.clip(x, 0, w - 1)), int(np.clip(y, 0, h - 1))
        if dist_out[yi, xi] >= extra:
            continue
        moved += 1
        dx, dy = x - center[0], y - center[1]
        L = math.hypot(dx, dy) + 1e-6
        dx, dy = dx / L, dy / L
        for step in range(1, 400):
            nx, ny = x + dx * step, y + dy * step
            xi, yi = int(np.clip(nx, 0, w - 1)), int(np.clip(ny, 0, h - 1))
            if dist_out[yi, xi] >= extra:
                out[i] = (nx, ny)
                break
    return out, moved


def rip_polygons(pts: np.ndarray, dist: np.ndarray, rng: np.random.Generator, n: int, length: tuple[float, float], base_w: tuple[float, float]) -> list[np.ndarray]:
    """Fissures triangulaires qui mordent dans le papier depuis le bord (pointe côté papier), bords cassés."""
    gy, gx = np.gradient(dist)
    polys = []
    idx = rng.choice(len(pts), size=n, replace=False)
    for i in idx:
        x, y = pts[i]
        xi, yi = int(np.clip(x, 0, dist.shape[1] - 1)), int(np.clip(y, 0, dist.shape[0] - 1))
        nx, ny = gx[yi, xi], gy[yi, xi]  # vers le trou
        L = math.hypot(nx, ny) + 1e-6
        nx, ny = -nx / L, -ny / L  # vers le papier
        px, py = -ny, nx
        Lr = rng.uniform(*length)
        wb = rng.uniform(*base_w)
        lean = rng.uniform(-0.45, 0.45)
        base_c = (x - nx * 6, y - ny * 6)
        tip = (x + nx * Lr + px * lean * Lr, y + ny * Lr + py * lean * Lr)
        tri = np.array([(base_c[0] + px * wb, base_c[1] + py * wb), tip, (base_c[0] - px * wb, base_c[1] - py * wb)])
        tri = midpoint_displace(tri, rng, closed=True, min_seg=3.0, sigmas=(0.10, 0.14, 0.18, 0.2), jag_p=0.0)
        polys.append(tri)
    return polys


# ----------------------------------------------------------------------------- liseré


def over(rgb: np.ndarray, a: np.ndarray, color: np.ndarray, alpha: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    alpha = np.clip(alpha, 0, 1)
    out_a = alpha + a * (1 - alpha)
    rgb = (color * alpha[..., None] + rgb * (a * (1 - alpha))[..., None]) / np.maximum(out_a, 1e-6)[..., None]
    return rgb, out_a


def noise_uv(u: np.ndarray, v: np.ndarray, cells_u: int, cells_v: int, rng: np.random.Generator) -> np.ndarray:
    """Bruit 2D en coordonnées (u périodique le long du bord, v en travers) — stries de fibres."""
    grid = rng.uniform(0, 1, size=(cells_v + 2, cells_u))
    coords = np.array([np.clip(v, 0, cells_v + 1), (u % 1.0) * cells_u])
    return map_coordinates(grid, coords, order=1, mode="wrap")


def draw_wisps(shape: tuple[int, int], tufts: list[dict], rng: np.random.Generator, ss: int = 3, wrap_w: int | None = None) -> np.ndarray:
    """Touffes de fibres : polylignes légèrement courbes tramées à ss×, → RGBA float (rgb 0..255, a 0..1)."""
    h, w = shape
    img = Image.new("RGBA", (w * ss, h * ss), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img, "RGBA")
    for t in tufts:
        x0, y0, nx, ny, strength = t["x"], t["y"], t["nx"], t["ny"], t["strength"]
        k = rng.integers(1, 4)
        for _ in range(k):
            L = rng.uniform(6.0, 26.0) * (0.6 + 0.6 * strength)
            ang = math.atan2(ny, nx) + rng.normal(0.0, 0.5)
            dx, dy = math.cos(ang), math.sin(ang)
            px, py = -dy, dx
            bend = rng.uniform(-0.45, 0.45) * L
            wd = rng.uniform(1.8, 3.2)
            alpha = rng.uniform(0.45, 0.9) * (0.6 + 0.4 * strength)
            col = FIBER if rng.uniform() < 0.72 else FIBER_SAND
            pts = []
            for s in np.linspace(0.0, 1.0, 7):
                # départ 1,5 px côté papier pour se raccorder au cœur de fibres
                xx = x0 - dx * 1.5 + dx * (L + 1.5) * s + px * bend * (s * s)
                yy = y0 - dy * 1.5 + dy * (L + 1.5) * s + py * bend * (s * s)
                pts.append((xx * ss, yy * ss))
            shifts = [0.0] if wrap_w is None else [0.0, -wrap_w * ss, wrap_w * ss]
            # alpha dégressif vers la pointe (3 tronçons)
            for j in range(3):
                seg = pts[j * 2 : j * 2 + 3]
                a_j = alpha * (1.0 - 0.32 * j)
                rgba = (int(col[0]), int(col[1]), int(col[2]), int(a_j * 255))
                for sh in shifts:
                    draw.line([(x + sh, y) for x, y in seg], fill=rgba, width=max(1, int(round(wd * ss * (1.0 - 0.2 * j)))), joint="curve")
    img = img.resize((w, h), Image.Resampling.BOX)
    arr = np.asarray(img).astype(np.float64)
    return arr  # rgb prémultiplié par PIL ? non : PIL garde rgb + alpha séparés.


def rim_layers(
    d: np.ndarray,
    u: np.ndarray,
    rng: np.random.Generator,
    hole_alpha: np.ndarray,
    shadow_offset: tuple[float, float],
    shadow_sigma: float,
    core_w: tuple[float, float],
    curl_w: float,
    wisps: np.ndarray,
    periodic_x: bool = False,
) -> np.ndarray:
    """Compose le liseré RGBA (rgb 0..255, a 0..255) à partir de la distance signée d (>0 = trou)."""
    h, w = d.shape
    gy, gx = np.gradient(d)
    norm = np.hypot(gx, gy) + 1e-6
    nx, ny = gx / norm, gy / norm  # normale sortante (vers le trou)
    lit = np.clip(nx * LIGHT[0] + ny * LIGHT[1], -1, 1)  # > 0 : tranche tournée vers la lumière
    dp = -d  # profondeur côté papier

    rgb = np.zeros((h, w, 3), dtype=np.float64)
    a = np.zeros((h, w), dtype=np.float64)
    mode = "wrap" if periodic_x else "nearest"

    # 1. Ombre portée du papier dans la cavité + occlusion de contact.
    paper = 1.0 - hole_alpha
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float64)
    shifted = map_coordinates(paper, [yy - shadow_offset[1], xx - shadow_offset[0]], order=1, mode=mode, cval=1.0)
    cast = gaussian_filter(shifted, shadow_sigma, mode=("nearest", "wrap") if periodic_x else "nearest")
    ao = 1.0 - smoothstep(0.0, 42.0, d)
    shadow_a = (1 - (1 - 0.60 * cast) * (1 - 0.30 * ao)) * hole_alpha
    rgb, a = over(rgb, a, SHADOW[None, None, :], shadow_a)

    # 2. Galbe du papier près du bord (côté papier) : lit → clair, ombre → sombre. Subtil.
    curl = (1.0 - smoothstep(0.0, curl_w, dp)) * (dp >= -0.5)
    rgb, a = over(rgb, a, CURL_DARK[None, None, :], curl * np.clip(-lit, 0, 1) ** 0.8 * 0.13 + curl * 0.035)
    rgb, a = over(rgb, a, CURL_LIGHT[None, None, :], curl * np.clip(lit, 0, 1) ** 0.8 * 0.13)

    # 3. Cœur de fibres claires (la pâte du papier arraché) : largeur très variable le long du bord,
    #    stries en travers, bord intérieur doux ; touffes (largeur ×3) aux accrocs.
    n_lo = noise_1d_periodic(4096, 64, rng, octaves=3)
    n_hi = noise_1d_periodic(4096, 420, rng, octaves=2, gain=0.4)
    lo = 0.5 + 0.5 * sample_periodic(n_lo, u)
    hi = np.clip(sample_periodic(n_hi, u), 0, 1)
    wc = core_w[0] + (core_w[1] - core_w[0]) * lo**2.2 + 0.7 * (core_w[1] - core_w[0]) * hi**2
    streak = noise_uv(u, dp / 3.0, 2400, 6, rng)  # stries EN TRAVERS du bord (fibres), assez larges pour survivre au sous-échantillonnage
    soft = 0.35 + 0.45 * (0.5 + 0.5 * sample_periodic(noise_1d_periodic(4096, 90, rng, octaves=2), u))
    core = (1.0 - smoothstep(soft * wc, wc, dp)) * (dp >= -0.6) * (0.28 + 0.72 * streak**1.8)
    core_col = FIBER[None, None, :] * (0.94 + 0.06 * streak[..., None]) + 8.0 * np.clip(lit, 0, 1)[..., None]
    rgb, a = over(rgb, a, np.clip(core_col, 0, 255), core)
    # Épaisseur de la couche de surface arrachée : fin liseré sombre à la limite intérieure du cœur (côté ombre).
    inner = np.clip(1.0 - np.abs(dp - wc) / 1.6, 0, 1) * (wc > 3.0)
    rgb, a = over(rgb, a, CURL_DARK[None, None, :], inner * (0.08 + 0.14 * np.clip(-lit, 0, 1)))

    # 4. Duvet : fibres microscopiques qui dépassent dans le trou, par plages (clumps), striées en travers.
    n_c = noise_1d_periodic(4096, 110, rng, octaves=3)
    clump = smoothstep(-0.05, 0.55, sample_periodic(n_c, u))
    fuzz_len = 2.5 + 9.0 * clump
    streak2 = noise_uv(u, d / 2.5, 2000, 4, rng)
    fuzz = clump * np.exp(-np.clip(d, 0, None) / fuzz_len) * (d > -0.5) * 0.95 * (0.25 + 0.75 * streak2**1.6)
    rgb, a = over(rgb, a, FIBER[None, None, :], fuzz)

    # 5. Touffes de fibres tramées (polylignes) — uniquement dans le trou (d > -1).
    wa = (wisps[..., 3] / 255.0) * (d > -1.0)
    rgb, a = over(rgb, a, wisps[..., :3], wa)

    # 6. Tranche d'épaisseur : trait clair côté lumière, sombre côté ombre, exactement sur le bord.
    line = np.clip(1.0 - np.abs(d) / 3.2, 0, 1)
    rgb, a = over(rgb, a, FIBER_HI[None, None, :], line * smoothstep(0.0, 0.4, lit) * 0.9)
    rgb, a = over(rgb, a, CURL_DARK[None, None, :], line * smoothstep(0.0, 0.4, -lit) * 0.6)

    out = np.zeros((h, w, 4), dtype=np.float64)
    out[..., :3] = rgb
    out[..., 3] = a * 255
    return out


def tufts_from_polygon(pts: np.ndarray, dist: np.ndarray, u_of: np.ndarray, clump_noise: np.ndarray, rng: np.random.Generator, density: float) -> list[dict]:
    gy, gx = np.gradient(dist)
    h, w = dist.shape
    tufts = []
    for x, y in pts:
        xi, yi = int(np.clip(x, 0, w - 1)), int(np.clip(y, 0, h - 1))
        cl = smoothstep(-0.05, 0.55, float(sample_periodic(clump_noise, np.array([u_of[yi, xi]]))[0]))
        if rng.uniform() > density * (0.15 + 0.85 * cl**1.5):
            continue
        nx, ny = gx[yi, xi], gy[yi, xi]
        L = math.hypot(nx, ny) + 1e-6
        tufts.append({"x": float(x), "y": float(y), "nx": nx / L, "ny": ny / L, "strength": cl})
    return tufts


# ----------------------------------------------------------------------------- trou


def build_hole() -> dict:
    rng = np.random.default_rng(SEED)
    stele = Image.open(BUILD / "stele-2x.png").convert("RGB")
    ih = round(H * IMG_FRAC)
    iw = round(stele.width * ih / stele.height)
    stele = stele.resize((iw, ih), Image.Resampling.LANCZOS)
    ix, iy = (W - iw) // 2, (H - ih) // 2
    canvas = np.zeros((H, W, 3), dtype=np.float64)
    canvas[...] = NAVY
    canvas[iy : iy + ih, ix : ix + iw] = np.asarray(stele).astype(np.float64)
    sil = np.abs(canvas - NAVY[None, None, :]).max(axis=2) > 8
    ys, xs = np.where(sil)
    sil_bbox = [int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1]
    dist_sil = distance_transform_edt(~sil)
    dilated = dist_sil < MARGIN_DIL
    protected = dist_sil < MARGIN_KEEP
    cy_, cx_ = [float(v) for v in np.argwhere(sil).mean(axis=0)]
    center = (cx_, cy_)

    # Polygone de base : 18 rayons irréguliers autour de la silhouette dilatée, bornés par la boîte.
    n_base = 13
    thetas = np.sort((np.arange(n_base) + rng.uniform(-0.28, 0.28, size=n_base)) * (2 * math.pi / n_base))
    r_dil = ray_radius(dilated, center, thetas, rmax=1200)
    box_mask = np.zeros((H, W), dtype=bool)
    box_mask[40:-40, 40:-40] = True
    r_box = ray_radius(box_mask, center, thetas, rmax=1200) - 60.0  # le liseré (et ses accrocs) doit rester dans la boîte
    r = np.minimum(r_dil * (1.0 + rng.uniform(0.02, 0.24, size=n_base)), r_box)
    base = np.stack([center[0] + r * np.cos(thetas), center[1] + r * np.sin(thetas)], axis=1)
    pts = midpoint_displace(base, rng, closed=True)
    pts, moved = repair_outside(pts, protected, center, rng)
    hole_alpha = rasterize_polygons((H, W), [pts])
    hole = hole_alpha > 0.5
    dist = signed_distance(hole)
    rips = rip_polygons(pts, dist, rng, n=7, length=(22.0, 60.0), base_w=(4.0, 9.0))
    hole_alpha = np.clip(hole_alpha + rasterize_polygons((H, W), rips), 0, 1)
    hole = hole_alpha > 0.5
    dist = signed_distance(hole)

    margin = float(dist_sil[~hole].min())  # distance stèle → papier le plus proche
    edge_alpha = max(float(hole_alpha[0].max()), float(hole_alpha[-1].max()), float(hole_alpha[:, 0].max()), float(hole_alpha[:, -1].max()))

    yy, xx = np.mgrid[0:H, 0:W].astype(np.float64)
    u = (np.arctan2(yy - cy_, xx - cx_) / (2 * math.pi)) % 1.0
    clump_noise = noise_1d_periodic(4096, 110, np.random.default_rng(SEED + 7), octaves=3)
    tufts = tufts_from_polygon(pts, dist, u, clump_noise, rng, density=0.3)
    wisps = draw_wisps((H, W), tufts, rng)
    rim = rim_layers(dist, u, rng, hole_alpha, shadow_offset=(26.0, 34.0), shadow_sigma=22.0, core_w=(3.0, 24.0), curl_w=46.0, wisps=wisps)

    mask = np.zeros((H, W, 4), dtype=np.uint8)
    mask[..., :3] = 255
    mask[..., 3] = (hole_alpha * 255).round().astype(np.uint8)
    Image.fromarray(mask, "RGBA").save(OUT / "hole-mask.webp", "WEBP", lossless=True, method=6)
    Image.fromarray(np.clip(rim, 0, 255).round().astype(np.uint8), "RGBA").save(OUT / "hole-rim.webp", "WEBP", quality=78, alpha_quality=72, method=6)

    # Aperçus : composite sur papier texturé (tuile 2×) + trou + stèle + liseré.
    tile = np.asarray(Image.open(OUT / "paper-2x.webp").convert("RGB")).astype(np.float64)
    paper_bg = np.tile(tile, (H // tile.shape[0] + 1, W // tile.shape[1] + 1, 1))[:H, :W]
    comp = canvas * hole_alpha[..., None] + paper_bg * (1 - hole_alpha[..., None])
    ra = rim[..., 3:4] / 255.0
    comp = rim[..., :3] * ra + comp * (1 - ra)
    im = Image.fromarray(np.clip(comp, 0, 255).round().astype(np.uint8), "RGB")
    im.save(BUILD / "hole-preview.png")
    im.resize((W // 2, H // 2), Image.Resampling.LANCZOS).save(BUILD / "hole-preview-1x.png")
    im.crop((60, 60, 660, 660)).save(BUILD / "crop-hole-topleft.png")
    im.crop((W - 660, H - 660, W - 60, H - 60)).save(BUILD / "crop-hole-bottomright.png")
    im.crop((300, 1180, 700, 1580)).resize((800, 800), Image.Resampling.LANCZOS).save(BUILD / "crop-hole-zoom2x.png")
    ys, xs = np.where(hole)
    return {
        "box": [W, H],
        "img": {"x": ix, "y": iy, "w": iw, "h": ih, "frac": IMG_FRAC},
        "stele_bbox": sil_bbox,
        "hole_bbox": [int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1],
        "min_margin_px": round(margin, 1),
        "vertices": int(len(pts)),
        "repaired_vertices": moved,
        "tufts": len(tufts),
        "box_edge_alpha": edge_alpha,
        "hole_to_box_px": [int(xs.min()), int(ys.min()), int(W - xs.max() - 1), int(H - ys.max() - 1)],
        "bytes": {p: (OUT / p).stat().st_size for p in ("hole-mask.webp", "hole-rim.webp")},
    }


# ----------------------------------------------------------------------------- bord bas


def build_edge() -> dict:
    rng = np.random.default_rng(SEED + 100)
    EW, EH = 4096, 320  # 2× → 2048×160 CSS, tuile en x
    pad = 256
    W2 = EW + 2 * pad
    # Ligne de base périodique : 8 segments de 512 px, hauteurs irrégulières, puis fractale.
    n_base = 24
    ys0 = 176 + rng.uniform(-26, 26, size=n_base)
    base = np.array([(i * EW / n_base, ys0[i % n_base]) for i in range(n_base + 1)])
    line = midpoint_displace(base, rng, closed=False, min_seg=3.0)
    line[:, 1] = np.clip(line[:, 1], 40.0, 262.0)
    polys = []
    for sh in (-EW, 0, EW):
        poly = [(x + sh + pad, y) for x, y in line]
        poly = [(poly[0][0], EH + 10)] + poly + [(poly[-1][0], EH + 10)]
        polys.append(np.array(poly))
    hole_alpha = rasterize_polygons((EH, W2), polys)
    hole = hole_alpha > 0.5
    dist = signed_distance(hole)
    # Fissures vers le haut (dans le papier) le long de la ligne — tirées sur la partie centrale, dupliquées ±EW.
    pts_c = np.array([(x + pad, y) for x, y in line])
    rips = rip_polygons(pts_c, dist, rng, n=12, length=(16.0, 44.0), base_w=(3.5, 8.0))
    rips_all = []
    for rp in rips:
        for sh in (-EW, 0, EW):
            rips_all.append(rp + np.array([sh, 0.0]))
    hole_alpha = np.clip(hole_alpha + rasterize_polygons((EH, W2), rips_all), 0, 1)
    hole = hole_alpha > 0.5
    dist = signed_distance(hole)
    yy, xx = np.mgrid[0:EH, 0:W2].astype(np.float64)
    u = ((xx - pad) / EW) % 1.0
    clump_noise = noise_1d_periodic(4096, 260, np.random.default_rng(SEED + 8), octaves=3)
    pts_all = np.concatenate([pts_c + np.array([sh, 0.0]) for sh in (-EW, 0, EW)])
    pts_all = pts_all[(pts_all[:, 0] > -40) & (pts_all[:, 0] < W2 + 40)]
    tufts = tufts_from_polygon(pts_all, dist, u, clump_noise, rng, density=0.26)
    wisps = draw_wisps((EH, W2), tufts, rng)
    rim = rim_layers(dist, u, rng, hole_alpha, shadow_offset=(20.0, 28.0), shadow_sigma=17.0, core_w=(1.6, 14.0), curl_w=38.0, wisps=wisps, periodic_x=False)
    seam_delta = float(np.abs(hole_alpha[:, pad] - hole_alpha[:, pad + EW]).max())
    hole_alpha = hole_alpha[:, pad : pad + EW]
    rim = rim[:, pad : pad + EW]
    mask = np.zeros((EH, EW, 4), dtype=np.uint8)
    mask[..., :3] = 255
    mask[..., 3] = ((1.0 - hole_alpha) * 255).round().astype(np.uint8)  # alpha = papier
    Image.fromarray(mask, "RGBA").save(OUT / "edge-mask.webp", "WEBP", lossless=True, method=6)
    Image.fromarray(np.clip(rim, 0, 255).round().astype(np.uint8), "RGBA").save(OUT / "edge-rim.webp", "WEBP", quality=78, alpha_quality=72, method=6)
    tile = np.asarray(Image.open(OUT / "paper-2x.webp").convert("RGB")).astype(np.float64)
    paper_bg = np.tile(tile, (EH // tile.shape[0] + 1, EW // tile.shape[1] + 1, 1))[:EH, :EW]
    comp = NAVY[None, None, :] * hole_alpha[..., None] + paper_bg * (1 - hole_alpha[..., None])
    ra = rim[..., 3:4] / 255.0
    comp = rim[..., :3] * ra + comp * (1 - ra)
    im = Image.fromarray(np.clip(comp, 0, 255).round().astype(np.uint8), "RGB")
    # Aperçu à cheval sur la couture (x = 0) pour vérifier la tuile.
    seam = np.concatenate([comp[:, EW - 700 :], comp[:, :700]], axis=1)
    Image.fromarray(np.clip(seam, 0, 255).round().astype(np.uint8), "RGB").save(BUILD / "edge-preview.png")
    im.crop((1200, 60, 1900, 300)).resize((1400, 480), Image.Resampling.LANCZOS).save(BUILD / "crop-edge-zoom2x.png")
    return {
        "size": [EW, EH],
        "line_range": [float(line[:, 1].min()), float(line[:, 1].max())],
        "seam_alpha_delta": seam_delta,
        "tufts": len(tufts),
        "bytes": {p: (OUT / p).stat().st_size for p in ("edge-mask.webp", "edge-rim.webp")},
    }


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    BUILD.mkdir(parents=True, exist_ok=True)
    meta = {"hole": build_hole(), "edge": build_edge()}
    (BUILD / "tear.json").write_text(json.dumps(meta, indent=2))
    print(json.dumps(meta, indent=2))


if __name__ == "__main__":
    main()
