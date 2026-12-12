"""Une image par point, avant à gauche, après à droite : uv run --with pillow python montage.py <dossier du banc>."""

import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

SRC, OUT = Path(sys.argv[1]), Path(__file__).parent
FONT = ImageFont.truetype("/System/Library/Fonts/Supplemental/Arial.ttf", 16)
POINTS = {
    "1-accord": [("1-accord-1440", "1-accord-1440"), ("1-accord-390", "1-accord-390")],
    "2-filets": [("2-filet-ia-1440", "2-filet-ia-1440"), ("2-filet-sante-390", "2-filet-sante-390")],
    "3-separateur": [("3-separateur-1440", "3-separateur-1440"), ("3-separateur-390", "3-separateur-390")],
    "4-palette": [("4-palette-1440", "4-palette-1440"), ("4-palette-390", "4-palette-390")],
    "5-travaux-390": [("5-travaux-390", "5-travaux-390")],
}
for name, rows in POINTS.items():
    pairs = [(Image.open(SRC / f"{a}-avant.png"), Image.open(SRC / f"{b}-apres.png")) for a, b in rows]
    col = max(i.width for p in pairs for i in p)
    img = Image.new("RGB", (col * 2 + 60, sum(max(a.height, b.height) + 44 for a, b in pairs) + 16), "#0c0d11")
    d, y = ImageDraw.Draw(img), 10
    for a, b in pairs:
        for x, label, im in ((20, "Avant", a), (col + 40, "Après", b)):
            d.text((x, y), label, font=FONT, fill="#c8cad4")
            img.paste(im, (x, y + 26))
        y += max(a.height, b.height) + 44
    img.save(OUT / f"{name}.png", optimize=True)
    print(name, img.size)
