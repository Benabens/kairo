# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow>=11.2", "numpy", "scipy"]
# ///
"""Étalonnage des images de la landing v2 vers le noir bleuté de la page (BG = #05070F).

- bg (fonds ChatGPT 1672×941) : noir → BG par remappage linéaire par canal (le blanc reste blanc),
  grain monochrome seedé (masque la faible résolution), export AVIF/WebP 1× (1600 px) et 2× (2560 px).
- stele (rendu sur fond noir) : détourage alpha — silhouette par seuil, trous remplis, petites taches retirées,
  halo noir dé-prémultiplié sur la bande de bord, plume de 1 px — export AVIF/WebP alpha 1×/2× + PNG de contrôle.
- poster (PNG alpha rendu par poster.mjs) : simple ré-échantillonnage + export AVIF/WebP alpha 1×/2×.
- grain : tuile 160×160 seedée (grain.png) posée en overlay CSS.

Tout est seedé : deux exécutions donnent les mêmes octets. Métadonnées dans assets/calibrate.json.
Usage : uv run scripts/landing/v2/calibrate.py [--bg v1 v2 v3] [--stele PATH] [--poster PATH] [--grain]
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = Path(__file__).resolve().parents[3]
REFS = ROOT / "design-refs"
ASSETS = ROOT / "mockups/landing/v2/assets"
META = ASSETS / "calibrate.json"
BG = np.array([0x05, 0x07, 0x0F], dtype=np.float64)  # noir bleuté de la page
SEED = 0x4B414952  # "KAIR"

BG_SOURCES = {
    "v1": REFS / "kairo-bg-v1-socle.png",
    "v2": REFS / "kairo-bg-v2-cannelures.png",
    "v3": REFS / "kairo-bg-v3-meandre.png",
}


def load_meta() -> dict:
    return json.loads(META.read_text()) if META.exists() else {}


def save_meta(meta: dict) -> None:
    META.write_text(json.dumps(meta, indent=2, ensure_ascii=False) + "\n")


def export(im: Image.Image, stem: str, *, avif_q: int, webp_q: int) -> dict[str, int]:
    sizes: dict[str, int] = {}
    p = ASSETS / f"{stem}.webp"
    im.save(p, "WEBP", quality=webp_q, method=6)
    sizes[p.name] = p.stat().st_size
    p = ASSETS / f"{stem}.avif"
    im.save(p, "AVIF", quality=avif_q, speed=4)
    sizes[p.name] = p.stat().st_size
    return sizes


def grain_field(shape: tuple[int, int], rng: np.random.Generator, sigma: float) -> np.ndarray:
    """Grain monochrome gaussien (σ en niveaux), légèrement corrélé (flou 0.6 px) pour ne pas scintiller."""
    g = rng.normal(0.0, sigma, size=shape)
    return ndimage.gaussian_filter(g, 0.6) * 1.25


def calibrate_bg(key: str) -> dict:
    src = BG_SOURCES[key]
    im = Image.open(src).convert("RGB")
    rgb = np.asarray(im).astype(np.float64)
    # Noir → BG, blanc → blanc, linéaire par canal.
    lifted = BG[None, None, :] + rgb * ((255.0 - BG[None, None, :]) / 255.0)
    base = Image.fromarray(np.clip(lifted, 0, 255).round().astype(np.uint8), "RGB")
    w, h = base.size
    out: dict = {"source": rel(src), "source_size": [w, h], "bg": "#05070F", "sizes": {}, "bytes": {}}
    rng = np.random.default_rng(SEED + (1 if key == "v1" else 2 if key == "v2" else 3))
    for tag, target_w in (("1x", 1600), ("2x", 2560)):
        target_h = round(h * target_w / w)
        resized = base.resize((target_w, target_h), Image.Resampling.LANCZOS)
        arr = np.asarray(resized).astype(np.float64)
        # Grain plus fort dans les zones sombres (là où le banding se voit), quasi nul dans les hautes lumières.
        lum = arr.mean(axis=2)
        weight = 1.0 - np.clip((lum - 40.0) / 120.0, 0.0, 1.0) * 0.7
        g = grain_field((target_h, target_w), rng, 2.6 if tag == "2x" else 2.0) * weight
        arr = np.clip(arr + g[..., None], 0, 255)
        final = Image.fromarray(arr.round().astype(np.uint8), "RGB")
        out["sizes"][tag] = [target_w, target_h]
        out["bytes"].update(export(final, f"bg-{key}-{tag}", avif_q=58 if tag == "1x" else 52, webp_q=80))
    # Contrôle : les coins doivent être BG à ±3.
    corners = np.stack([lifted[0, 0], lifted[0, -1], lifted[-1, 0], lifted[-1, -1]])
    out["corner_max_delta"] = float(np.abs(corners - BG).max())
    return out


def rel(p: Path) -> str:
    p = p.resolve()
    try:
        return str(p.relative_to(ROOT))
    except ValueError:
        return str(p)


def cut_stele(src: Path, display_h: int = 700) -> dict:
    im = Image.open(src).convert("RGB")
    rgb = np.asarray(im).astype(np.float64)
    maxc = rgb.max(axis=2)
    # Le fond source porte une nébulosité bleu sombre (jusqu'à ~35) : seuil haut, puis on ne garde que les
    # grandes composantes (les trois pierres, avec les tiges qui les enlacent), trous remplis, bord dilaté d'1 px
    # pour conserver la frange anti-aliasée réelle.
    binary = maxc > 38.0
    binary = ndimage.binary_opening(binary, iterations=2)
    labels, n = ndimage.label(binary)
    if n:
        sizes = ndimage.sum(binary, labels, range(1, n + 1))
        keep = np.zeros_like(binary)
        for idx, s in enumerate(sizes, start=1):
            if s >= 2500:
                keep |= labels == idx
        binary = keep
    binary = ndimage.binary_fill_holes(ndimage.binary_closing(binary, iterations=3))
    binary = ndimage.binary_dilation(binary, iterations=1)
    # Alpha : masque binaire adouci (plume ~1 px), coverage estimée dans la bande de bord.
    soft = ndimage.gaussian_filter(binary.astype(np.float64), 0.9)
    band = ndimage.binary_dilation(binary, iterations=2) & ~ndimage.binary_erosion(binary, iterations=2)
    coverage = np.clip((maxc - 6.0) / 34.0, 0.0, 1.0)
    alpha = np.where(band, np.minimum(soft, np.maximum(coverage, 0.0)), soft)
    alpha = np.clip(alpha, 0.0, 1.0)
    # Dé-prémultiplication du halo noir (le rendu est composé sur noir) sur la bande de bord seulement.
    div = np.where(band, np.maximum(alpha, 0.15), 1.0)
    rgb_out = np.clip(rgb / div[..., None], 0, 255)
    ys, xs = np.where(binary)
    m = 26
    x0, x1 = max(0, xs.min() - m), min(rgb.shape[1], xs.max() + 1 + m)
    y0, y1 = max(0, ys.min() - m), min(rgb.shape[0], ys.max() + 1 + m)
    rgba = np.dstack([rgb_out, alpha * 255.0])[y0:y1, x0:x1]
    cut = Image.fromarray(rgba.round().astype(np.uint8), "RGBA")
    cw, ch = cut.size
    (ASSETS / "stele-cut.png").parent.mkdir(parents=True, exist_ok=True)
    out: dict = {
        "source": rel(src),
        "bbox": [int(x0), int(y0), int(x1), int(y1)],
        "cut_size": [cw, ch],
        "display_h_css": display_h,
        "sizes": {},
        "bytes": {},
    }
    for tag, target_h in (("1x", display_h), ("2x", display_h * 2)):
        target_w = round(cw * target_h / ch)
        resized = cut.resize((target_w, target_h), Image.Resampling.LANCZOS)
        out["sizes"][tag] = [target_w, target_h]
        out["bytes"].update(export(resized, f"stele-cut-{tag}", avif_q=64, webp_q=86))
        if tag == "2x":
            resized.save(ASSETS / "stele-cut.png", optimize=True)
    # Contrôles : alpha nul sur le bord de la découpe, silhouette non vide.
    a = np.asarray(cut)[..., 3]
    out["edge_alpha_max"] = int(max(a[0].max(), a[-1].max(), a[:, 0].max(), a[:, -1].max()))
    out["silhouette_px"] = int(binary.sum())
    return out


def convert_poster(src: Path, display_h: int) -> dict:
    im = Image.open(src).convert("RGBA")
    w, h = im.size
    out: dict = {"source": rel(src), "source_size": [w, h], "sizes": {}, "bytes": {}}
    for tag, target_h in (("1x", display_h), ("2x", display_h * 2)):
        target_w = round(w * target_h / h)
        resized = im.resize((target_w, target_h), Image.Resampling.LANCZOS)
        out["sizes"][tag] = [target_w, target_h]
        out["bytes"].update(export(resized, f"stele-poster-{tag}", avif_q=64, webp_q=86))
    return out


def make_grain() -> dict:
    rng = np.random.default_rng(SEED + 99)
    n = 128
    g = rng.normal(0.0, 1.0, size=(n, n))
    g = (g - g.min()) / (g.max() - g.min())
    lum = (g * 255).round().astype(np.uint8)
    p = ASSETS / "grain.png"
    Image.fromarray(lum, "L").save(p, optimize=True)
    return {"size": [n, n], "bytes": p.stat().st_size}


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--bg", nargs="*", default=[])
    ap.add_argument("--stele", type=Path)
    ap.add_argument("--stele-h", type=int, default=700)
    ap.add_argument("--poster", type=Path)
    ap.add_argument("--poster-h", type=int, default=600)
    ap.add_argument("--grain", action="store_true")
    args = ap.parse_args()
    ASSETS.mkdir(parents=True, exist_ok=True)
    meta = load_meta()
    for key in args.bg:
        if not BG_SOURCES[key].exists():
            print(f"bg {key}: source absente ({BG_SOURCES[key].name}) — ignoré")
            continue
        meta[f"bg-{key}"] = calibrate_bg(key)
        print(f"bg {key}:", json.dumps(meta[f"bg-{key}"]["bytes"]), "Δcoins", meta[f"bg-{key}"]["corner_max_delta"])
    if args.stele:
        meta["stele"] = cut_stele(args.stele, args.stele_h)
        print("stele:", json.dumps({k: meta["stele"][k] for k in ("source", "cut_size", "bytes", "edge_alpha_max", "silhouette_px")}))
    if args.poster:
        meta["poster"] = convert_poster(args.poster, args.poster_h)
        print("poster:", json.dumps(meta["poster"]["bytes"]))
    if args.grain:
        meta["grain"] = make_grain()
        print("grain:", meta["grain"])
    save_meta(meta)


if __name__ == "__main__":
    main()
