# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow>=11.2"]
# ///
"""Vignettes de l'index comparatif à partir des captures 1440×900 → assets/thumb-0N.webp (960 px de large)."""
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parents[3]
SHOTS = ROOT / "mockups/landing/v2/shots"
ASSETS = ROOT / "mockups/landing/v2/assets"
for stem in ("01-stele", "02-cannelures", "03-kairos", "04-meandre"):
    src = SHOTS / f"{stem}-1440.png"
    if not src.exists():
        print("absente :", src.name)
        continue
    im = Image.open(src).convert("RGB")
    im = im.resize((960, round(im.height * 960 / im.width)), Image.Resampling.LANCZOS)
    out = ASSETS / f"thumb-{stem[:2]}.webp"
    im.save(out, "WEBP", quality=80, method=6)
    print(out.name, out.stat().st_size // 1024, "Ko")
