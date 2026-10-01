# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow>=11.2", "pillow-avif-plugin>=1.5"]
# ///
"""Poster de repli v3 : stele-poster.png (alpha, 2× = 1040×1520, rendu par poster.mjs) → AVIF/WebP alpha 1× et 2×.
Gate : ≤ 200 Ko par fichier. Usage : uv run --quiet poster.py"""
from pathlib import Path
from PIL import Image
import pillow_avif  # noqa: F401  (enregistre le codec AVIF)

ROOT = Path(__file__).resolve().parents[3]
ASSETS = ROOT / "mockups/landing/v3/assets"
src = Image.open(ASSETS / "stele-poster.png").convert("RGBA")
assert src.size == (1040, 1520), src.size
out = {}
for tag, size in (("2x", (1040, 1520)), ("1x", (520, 760))):
    im = src if size == src.size else src.resize(size, Image.LANCZOS)
    p = ASSETS / f"stele-poster-{tag}.webp"; im.save(p, "WEBP", quality=88, method=6, alpha_quality=90); out[p.name] = p.stat().st_size
    p = ASSETS / f"stele-poster-{tag}.avif"; im.save(p, "AVIF", quality=66, speed=4); out[p.name] = p.stat().st_size
for k, v in out.items():
    print(f"{k:28s} {v/1024:6.0f} Ko {'✓' if v <= 200*1024 else '✗ > 200 Ko'}")
