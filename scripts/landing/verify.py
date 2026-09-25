# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow>=11.2", "numpy", "scipy"]
# ///
"""Gates pixel de la section 6 (sur les captures de check.mjs) :

1. Stèle ENTIÈRE dans le trou aux 3 tailles : on recompose ce que le navigateur DOIT afficher dans
   le rectangle de l'image (asset stèle redimensionné, ombre/liseré composés par-dessus) et on
   compare pixel à pixel avec la capture : si du papier couvrait une partie de la stèle, l'écart
   serait massif. On vérifie aussi un anneau de navy autour de la silhouette (marge réelle).
2. Contraste mesuré SUR LE RENDU : luminance du papier échantillonnée à côté des textes
   (moyenne et 1er centile = pire cas), contre les couleurs d'encre calculées.
3. Découpes de revue (bord du trou, bord bas, papier) à 100 % et zoom 2× → .build/review/.
"""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
from PIL import Image

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
CHECK = HERE / ".build/check"
REVIEW = HERE / ".build/review"
ASSETS = ROOT / "mockups/landing/assets"
NAVY = np.array([0x04, 0x12, 0x3F], dtype=np.float64)


def srgb_to_lin(c: np.ndarray) -> np.ndarray:
    c = c / 255.0
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def luminance(rgb: np.ndarray) -> np.ndarray:
    lin = srgb_to_lin(rgb.astype(np.float64))
    return 0.2126 * lin[..., 0] + 0.7152 * lin[..., 1] + 0.0722 * lin[..., 2]


def contrast(l1: float, l2: float) -> float:
    a, b = max(l1, l2), min(l1, l2)
    return (a + 0.05) / (b + 0.05)


def parse_css_color(s: str) -> np.ndarray:
    s = s.strip()
    if s.startswith("#"):
        return np.array([int(s[1:3], 16), int(s[3:5], 16), int(s[5:7], 16)], dtype=np.float64)
    nums = [float(x) for x in s[s.index("(") + 1 : s.rindex(")")].replace("/", " ").replace(",", " ").split()]
    return np.array(nums[:3], dtype=np.float64)


def stele_check(shot: np.ndarray, r: dict, dpr: int) -> dict:
    rect = r["rects_after"]["stele"]
    cav = r["rects_after"]["cavity"]
    x0, y0 = int(round(rect["x"] * dpr)), int(round(rect["y"] * dpr))
    w, h = int(round(rect["w"] * dpr)), int(round(rect["h"] * dpr))
    # Référence = l'asset que le navigateur a réellement chargé (AVIF, lossy), pas le PNG source.
    asset = Image.open(ASSETS / ("stele-2x.avif" if dpr >= 2 else "stele-1x.avif")).convert("RGB").resize((w, h), Image.Resampling.LANCZOS)
    exp = np.asarray(asset).astype(np.float64)
    # Liseré (ombre) composé par-dessus, comme le navigateur : le rim couvre la boîte .tear entière.
    rim = Image.open(ASSETS / "hole-rim.webp").convert("RGBA").resize((int(round(cav["w"] * dpr)), int(round(cav["h"] * dpr))), Image.Resampling.LANCZOS)
    rim = np.asarray(rim).astype(np.float64)
    ox, oy = x0 - int(round(cav["x"] * dpr)), y0 - int(round(cav["y"] * dpr))
    rim_c = rim[oy : oy + h, ox : ox + w]
    ra = rim_c[..., 3:4] / 255.0
    exp = rim_c[..., :3] * ra + exp * (1 - ra)
    got = shot[y0 : y0 + h, x0 : x0 + w, :3].astype(np.float64)
    sil = np.abs(np.asarray(asset).astype(np.float64) - NAVY).max(axis=2) > 12
    from scipy.ndimage import binary_erosion, binary_dilation

    sil_in = binary_erosion(sil, iterations=2)
    diff = np.abs(got - exp).max(axis=2)
    bad = (diff > 60) & sil_in
    # Le vrai mode de défaillance : du PAPIER (clair, chaud) là où la stèle doit être.
    paper_mask = (got.mean(axis=2) > 170) & ((got[..., 0] - got[..., 2]) > 15) & (diff > 60) & sil_in
    paper_in = binary_erosion(paper_mask, iterations=2).sum()  # une ZONE (≥ 5×5), pas du bruit de rééchantillonnage isolé
    # Anneau de 4..12 px CSS autour de la silhouette : doit être navy/ombre, jamais papier.
    ring = binary_dilation(sil, iterations=12 * dpr) & ~binary_dilation(sil, iterations=4 * dpr)
    ring_px = got[ring]
    paperlike = (ring_px.mean(axis=1) > 150) & ((ring_px[:, 0] - ring_px[:, 2]) > 15)
    return {
        "img_rect_css": [rect["x"], rect["y"], rect["w"], rect["h"]],
        "silhouette_px": int(sil_in.sum()),
        "mismatch_px": int(bad.sum()),
        "mismatch_pct": round(100.0 * bad.sum() / max(1, sil_in.sum()), 3),
        "paper_inside_px": int(paper_in),
        "mean_abs_diff": round(float(diff[sil_in].mean()), 2),
        "ring_px": int(ring.sum()),
        "ring_paperlike_px": int(paperlike.sum()),
        # Gate : aucune zone de papier dans la silhouette, aucun papier dans l'anneau, et la stèle bien rendue
        # (écart moyen faible). Les écarts isolés > 60 sont du rééchantillonnage (AVIF 2× → boîte), rapportés à titre indicatif.
        "ok": bool(paper_in == 0 and paperlike.sum() == 0 and float(diff[sil_in].mean()) < 14.0),
    }


def sample_paper(shot: np.ndarray, x: int, y: int, w: int, h: int) -> dict:
    reg = shot[max(0, y) : y + h, max(0, x) : x + w, :3]
    lum = luminance(reg)
    return {"mean": float(lum.mean()), "p1": float(np.percentile(lum, 1)), "min": float(lum.min())}


def contrast_check(shot: np.ndarray, r: dict) -> list[dict]:
    rects = r["rects_after"]
    out = []
    # Papier à gauche du bloc de texte (marge), sur toute la hauteur du copy.
    c = rects["copy"]
    h1 = rects["h1"]
    paper = sample_paper(shot, int(c["x"]) - 60, int(h1["y"]), 50, int(c["h"]))
    for key, need in (("h1", 3.0), ("sub", 4.5), ("pill", 4.5), ("nav", 4.5), ("cta2", 4.5)):
        col = parse_css_color(rects[key]["color"])
        L = float(luminance(col[None, :])[0])
        out.append({"element": key, "color": rects[key]["color"], "bg": "papier (rendu)", "ratio_mean": round(contrast(L, paper["mean"]), 2), "ratio_worst": round(contrast(L, paper["p1"]), 2), "need": need, "ok": contrast(L, paper["p1"]) >= need})
    # CTA primaire : sand sur navy (aplat) ; section navy : sand / on-navy-2 sur navy.
    navy_L = float(luminance(NAVY[None, :])[0])
    for key, need in (("cta1", 4.5), ("next_h2", 3.0), ("next_p", 4.5)):
        col = parse_css_color(rects[key]["color"])
        L = float(luminance(col[None, :])[0])
        out.append({"element": key, "color": rects[key]["color"], "bg": "#04123F", "ratio_mean": round(contrast(L, navy_L), 2), "ratio_worst": round(contrast(L, navy_L), 2), "need": need, "ok": contrast(L, navy_L) >= need})
    return out


def review_crops(vp: str, r: dict) -> None:
    REVIEW.mkdir(parents=True, exist_ok=True)
    one = Image.open(CHECK / f"{vp}.png").convert("RGB")
    two = Image.open(CHECK / f"{vp}-2x.png").convert("RGB")
    cav = r["rects_after"]["cavity"]
    x, y, w, h = int(cav["x"]), int(cav["y"]), int(cav["w"]), int(cav["h"])
    # bord gauche du trou à 100 % (1× device) et à 200 % (pixels DPR 2 affichés 1:1 = zoom 2×)
    one.crop((x - 20, y + h // 4, x + w // 2, y + h // 4 + 300)).save(REVIEW / f"{vp}-hole-100.png")
    two.crop(((x - 20) * 2, (y + h // 4) * 2, (x + w // 2) * 2, (y + h // 4 + 300) * 2)).save(REVIEW / f"{vp}-hole-200.png")
    two.crop(((x + w // 3) * 2, (y - 10) * 2, (x + w) * 2, (y + 220) * 2)).save(REVIEW / f"{vp}-hole-top-200.png")
    W, H = one.size
    nb = int(r["rects_after"]["next"]["y"])  # bas du hero = haut de la section navy
    one.crop((W // 4, nb - 150, W // 4 + 600, nb + 30)).save(REVIEW / f"{vp}-edge-100.png")
    two.crop((W // 2, (nb - 150) * 2, W // 2 + 1200, (nb + 30) * 2)).save(REVIEW / f"{vp}-edge-200.png")
    h1 = r["rects_after"]["h1"]
    two.crop((int(h1["x"]) * 2, int(h1["y"]) * 2, int(h1["x"] + 500) * 2, int(h1["y"] + 130) * 2)).save(REVIEW / f"{vp}-text-200.png")


def main() -> None:
    report = json.loads((CHECK / "report.json").read_text())
    results = {}
    for vp, r in report["viewports"].items():
        shot = np.asarray(Image.open(CHECK / f"{vp}.png").convert("RGB"))
        shot2 = np.asarray(Image.open(CHECK / f"{vp}-2x.png").convert("RGB"))
        results[vp] = {
            "stele_in_hole_1x": stele_check(shot, r, 1),
            "stele_in_hole_2x": stele_check(shot2, r, 2),
            "contrast": contrast_check(shot, r),
        }
        review_crops(vp, r)
    (CHECK / "verify.json").write_text(json.dumps(results, indent=2))
    for vp, res in results.items():
        s1, s2 = res["stele_in_hole_1x"], res["stele_in_hole_2x"]
        print(f"[{vp}] stèle dans le trou — 1×: papier dans la silhouette {s1['paper_inside_px']} px, écarts {s1['mismatch_px']}/{s1['silhouette_px']} (Δ moy {s1['mean_abs_diff']}), anneau papier {s1['ring_paperlike_px']}/{s1['ring_px']} → {'OK' if s1['ok'] else 'ÉCHEC'} ; 2×: papier {s2['paper_inside_px']}, écarts {s2['mismatch_px']}/{s2['silhouette_px']}, anneau {s2['ring_paperlike_px']} → {'OK' if s2['ok'] else 'ÉCHEC'}")
        for c in res["contrast"]:
            print(f"   contraste {c['element']:8s} {c['color']:>18s} sur {c['bg']:15s} moy {c['ratio_mean']:5.2f} · pire {c['ratio_worst']:5.2f} (≥ {c['need']}) {'OK' if c['ok'] else 'ÉCHEC'}")


if __name__ == "__main__":
    main()
