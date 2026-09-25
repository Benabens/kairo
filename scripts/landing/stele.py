# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow>=11.2", "numpy", "scipy"]
# ///
"""Étalonnage + recadrage de la stèle pour le hero « déchirure ».

Entrée  : mockups/landing/assets/stele-source.png (1671×941, fond presque noir).
Sorties : mockups/landing/assets/stele-{1x,2x}.{avif,webp} + .build/stele-2x.png (pour tear.py).

Étalonnage : le noir du rendu devient EXACTEMENT le navy de la page (#04123F) — les
ombres de la pierre reçoivent une part de navy (rebond ambiant cohérent avec la cavité),
les tons éclairés de la pierre restent intacts (ils dialoguent avec le sand).
Aucun filtre CSS au runtime : tout est cuit ici, de façon reproductible.
"""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / "mockups/landing/assets/stele-source.png"
OUT = ROOT / "mockups/landing/assets"
BUILD = Path(__file__).resolve().parent / ".build"

NAVY = np.array([0x04, 0x12, 0x3F], dtype=np.float64)

# Recadrage (coordonnées source) : boîte de la stèle = x 920–1266, y 52–879 (centre x ≈ 1093).
CROP_X0, CROP_X1 = 843, 1343  # 500 px de large, centré sur la stèle
CROP_Y0, CROP_Y1 = 0, 941

# Taille d'affichage maximale (CSS px) : trou ≤ 860 px de haut, image = 84 % du trou → 722 px.
DISPLAY_H = 722


def smoothstep(e0: float, e1: float, x: np.ndarray) -> np.ndarray:
    t = np.clip((x - e0) / (e1 - e0), 0.0, 1.0)
    return t * t * (3 - 2 * t)


def calibrate(rgb: np.ndarray) -> np.ndarray:
    """rgb float [0,255] → étalonné. Noir → navy, ombres teintées, hautes lumières intactes."""
    lum = 0.299 * rgb[..., 0] + 0.587 * rgb[..., 1] + 0.114 * rgb[..., 2]
    # Part de navy injectée dans les ombres : 1 dans le noir, 0 dès que la pierre est éclairée.
    k = 1.0 - smoothstep(10.0, 85.0, lum)
    lifted = rgb + k[..., None] * NAVY[None, None, :] * (1.0 - rgb / 255.0)
    # Le fond (lum ≤ ~8) est forcé à un navy PLAT : aucun bruit du rendu ne subsiste,
    # la jonction avec le navy CSS de la cavité est invisible.
    s = smoothstep(6.0, 16.0, lum)
    out = (1.0 - s)[..., None] * NAVY[None, None, :] + s[..., None] * lifted
    return np.clip(out, 0, 255)


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    BUILD.mkdir(parents=True, exist_ok=True)
    src = Image.open(SRC).convert("RGB")
    crop = src.crop((CROP_X0, CROP_Y0, CROP_X1, CROP_Y1))
    rgb = np.asarray(crop).astype(np.float64)
    cal = calibrate(rgb)
    # Silhouette (pixels qui diffèrent du navy plat) → boîte, réutilisée par tear.py.
    diff = np.abs(cal - NAVY[None, None, :]).max(axis=2)
    mask = diff > 6
    ys, xs = np.where(mask)
    bbox = [int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1]
    full = Image.fromarray(cal.round().astype(np.uint8), "RGB")
    w, h = full.size

    # 2× : 1444 px de haut (upscale Lanczos depuis 941 : la pierre est un rendu doux, ça tient).
    h2 = DISPLAY_H * 2
    w2 = round(w * h2 / h)
    im2 = full.resize((w2, h2), Image.Resampling.LANCZOS)
    h1 = DISPLAY_H
    w1 = round(w * h1 / h)
    im1 = full.resize((w1, h1), Image.Resampling.LANCZOS)

    im2.save(BUILD / "stele-2x.png", optimize=True)
    sizes: dict[str, int] = {}
    for name, im in (("stele-1x", im1), ("stele-2x", im2)):
        p = OUT / f"{name}.webp"
        im.save(p, "WEBP", quality=84, method=6)
        sizes[p.name] = p.stat().st_size
        p = OUT / f"{name}.avif"
        im.save(p, "AVIF", quality=62, speed=4)
        sizes[p.name] = p.stat().st_size

    meta = {
        "crop": [CROP_X0, CROP_Y0, CROP_X1, CROP_Y1],
        "crop_size": [w, h],
        "bbox_in_crop": bbox,
        "display_h_css": DISPLAY_H,
        "sizes": {"1x": [w1, h1], "2x": [w2, h2]},
        "bytes": sizes,
        "navy": "#04123F",
    }
    (BUILD / "stele.json").write_text(json.dumps(meta, indent=2))
    print(json.dumps(meta, indent=2))
    # Contrôle : le bord du recadrage doit être navy plat.
    border = np.concatenate([cal[0], cal[-1], cal[:, 0], cal[:, -1]])
    print("bord max |Δ navy| =", float(np.abs(border - NAVY).max()))


if __name__ == "__main__":
    main()
