# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow>=11.2", "numpy", "scipy"]
# ///
"""Texture papier sand, pré-rendue, tuilable, seedée.

Sorties (mockups/landing/assets/) :
- paper-2x.webp : tuile 512×512 px device (= 256 px CSS à DPR 2) — grain + fibres + flocons.
- paper-1x.webp : la même réduite en 256×256 (DPR 1).
- paper-shade.webp : voile RGBA très basse fréquence (256×256), étiré sur toute la feuille
  (background-size 100 % 100 %) : variations de ton non répétitives, « papier ombré ».

Périodicité : les bruits sont générés en mode wrap et les filtres de fibres en FFT →
la tuile se répète sans couture.
"""

from __future__ import annotations

from pathlib import Path

import numpy as np
from PIL import Image

from noise import fbm, value_noise

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "mockups/landing/assets"

SAND = np.array([0xE7, 0xD8, 0xBC], dtype=np.float64)  # papier
SAND_SHADE = np.array([0xD3, 0xC0, 0x9B], dtype=np.float64)  # papier ombré (tons sombres du grain)
FIBER = np.array([0xF7, 0xF1, 0xE4], dtype=np.float64)  # fibre claire
NAVY = np.array([0x04, 0x12, 0x3F], dtype=np.float64)
SEED = 20260925
N = 512


def aniso_streaks(shape: tuple[int, int], angle_deg: float, s_along: float, s_across: float, rng: np.random.Generator) -> np.ndarray:
    """Bruit blanc filtré par une gaussienne anisotrope orientée (FFT → périodique). Sortie normalisée σ=1."""
    h, w = shape
    y = np.fft.fftfreq(h) * h
    x = np.fft.fftfreq(w) * w
    yy, xx = np.meshgrid(y, x, indexing="ij")
    a = np.deg2rad(angle_deg)
    u = xx * np.cos(a) + yy * np.sin(a)
    v = -xx * np.sin(a) + yy * np.cos(a)
    kernel = np.exp(-0.5 * ((u / s_along) ** 2 + (v / s_across) ** 2))
    kernel /= kernel.sum()
    noise = rng.standard_normal(size=shape)
    out = np.real(np.fft.ifft2(np.fft.fft2(noise) * np.fft.fft2(kernel)))
    return out / (out.std() + 1e-9)


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    rng = np.random.default_rng(SEED)
    shape = (N, N)

    # 1. Grain fin (deux échelles) — ±1 normalisé.
    grain = 0.6 * value_noise(shape, (2.6, 2.6), rng) + 0.4 * value_noise(shape, (5.0, 5.0), rng)
    grain += 0.25 * rng.standard_normal(size=shape)
    # 2. Fibres : trois orientations, fibres courtes et fines, surtout claires.
    fib = np.zeros(shape)
    for ang, sa, sc, amp in ((-18.0, 7.0, 0.75, 1.0), (37.0, 9.0, 0.7, 0.8), (79.0, 5.0, 0.8, 0.6)):
        fib += amp * aniso_streaks(shape, ang, sa, sc, rng)
    fib /= fib.std() + 1e-9
    fibers_light = np.clip(fib - 1.1, 0, None)  # seules les fibres saillantes ressortent
    fibers_dark = np.clip(-fib - 1.6, 0, None)
    # 3. Marbrures basse fréquence (périodiques dans la tuile, faible amplitude).
    mottle = fbm(shape, 128, rng, octaves=3)
    # 4. Flocons (inclusions) rares et minuscules.
    flecks = (rng.uniform(size=shape) < 0.0009).astype(np.float64)
    from scipy.ndimage import gaussian_filter

    flecks = gaussian_filter(flecks, 0.7)
    flecks /= flecks.max() + 1e-9

    # Assemblage en luminance relative (0 = sand nominal).
    lum = 0.040 * grain + 0.075 * fibers_light - 0.040 * fibers_dark + 0.028 * mottle - 0.22 * flecks
    dark = np.clip(-lum, 0, None)  # part sombre → tirée vers « papier ombré » (plus chaud)
    light = np.clip(lum, 0, None)  # part claire → tirée vers « fibre claire »
    rgb = SAND[None, None, :] * (1 - dark[..., None] * 2.2) + SAND_SHADE[None, None, :] * (dark[..., None] * 2.2)
    rgb = rgb * (1 - light[..., None] * 2.0) + FIBER[None, None, :] * (light[..., None] * 2.0)
    rgb = np.clip(rgb, 0, 255)
    tile2 = Image.fromarray(rgb.round().astype(np.uint8), "RGB")
    tile1 = tile2.resize((N // 2, N // 2), Image.Resampling.LANCZOS)
    tile2.save(OUT / "paper-2x.webp", "WEBP", quality=88, method=6)
    tile1.save(OUT / "paper-1x.webp", "WEBP", quality=88, method=6)

    # Voile de ton (non tuilé, étiré) : navy très dilué, alpha 0–0.10, fBm large.
    shade_shape = (256, 256)
    m = fbm(shade_shape, 64, np.random.default_rng(SEED + 1), octaves=3)
    m2 = fbm(shade_shape, 24, np.random.default_rng(SEED + 2), octaves=2)
    alpha = np.clip(0.045 + 0.04 * m + 0.018 * m2, 0, 0.10)
    shade = np.zeros((*shade_shape, 4), dtype=np.float64)
    shade[..., :3] = np.array([0x5A, 0x4A, 0x30])[None, None, :]  # brun-ombre chaud (papier ombré, pas navy)
    shade[..., 3] = alpha * 255
    Image.fromarray(shade.round().astype(np.uint8), "RGBA").save(OUT / "paper-shade.webp", "WEBP", quality=80, method=6)

    # Contrôle : luminance min/max de la tuile (pour le calcul de contraste texte/papier).
    y = 0.2126 * rgb[..., 0] + 0.7152 * rgb[..., 1] + 0.0722 * rgb[..., 2]
    print("tuile: lum moyenne", round(float(y.mean()), 1), "min", round(float(y.min()), 1), "max", round(float(y.max()), 1))
    for p in ("paper-2x.webp", "paper-1x.webp", "paper-shade.webp"):
        print(p, (OUT / p).stat().st_size, "octets")
    # Aperçu 2×2 tuiles pour vérifier la couture.
    prev = Image.new("RGB", (N * 2, N * 2))
    for i in range(2):
        for j in range(2):
            prev.paste(tile2, (i * N, j * N))
    prev.save(Path(__file__).resolve().parent / ".build" / "paper-preview.png")


if __name__ == "__main__":
    main()
