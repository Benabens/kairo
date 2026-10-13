# Générateur du wordmark « maison v9 » (copie versionnée de design-refs/fonts/kairo-sans/build_v9.py, dossier gitignoré).
# Usage : cd docs/brand && AVAR=1 WS=0.74 python3 build_wordmark.py  → écrit kairo-lockup-p1.svg et kairo-wordmark-p1.svg (= les masters, à renommer).
"""Kairo — wordmark dessiné maison (aucune police tierce : uniquement cercles, rectangles, traits).
Principe : UNE seule épaisseur de trait pour toutes les lettres = le fût du i-comète de la stèle.
Hauteurs dérivées de la stèle (base fût 9) : tiret 12 + écart 6 + fût 22 = hauteur d'x ; + écart 6 + point 16 = ascendante.
Coordonnées : y vers le bas, ligne de base à y = 0.
"""
import math, sys

# v2 : plus de matière (trait = 27 % de la hauteur d'x), le i-comète garde les proportions exactes de la stèle
XH = 510.0; ASC = 750.0
S = 0.27 * XH                     # épaisseur des lettres
CW = (ASC + 10) / (62 / 9)        # fût du i-comète (proportions de la stèle, haut du point = ascendante + 10)
u = CW / 9                        # 1 unité « stèle » pour le i
OV = 0.07 * S                     # dépassement optique des rondes
SB_ST, SB_RD = 0.46 * S, 0.30 * S # approches : droites / rondes

parts, clips, x = [], [], 0.0
def rect(x0, y0, w, h, r=0): parts.append(f'<rect x="{x0:.1f}" y="{-(y0+h):.1f}" width="{w:.1f}" height="{h:.1f}" rx="{r:.1f}"/>')
def ring(cx, cy, R, r): parts.append(
    f'<path fill-rule="evenodd" d="M{cx-R:.1f},{-cy:.1f}a{R:.1f},{R:.1f} 0 1,0 {2*R:.1f},0a{R:.1f},{R:.1f} 0 1,0 {-2*R:.1f},0Z'
    f'M{cx-r:.1f},{-cy:.1f}a{r:.1f},{r:.1f} 0 1,0 {2*r:.1f},0a{r:.1f},{r:.1f} 0 1,0 {-2*r:.1f},0Z"/>')
def stroke(d, cap="butt", clip=None):
    c = f' clip-path="url(#{clip})"' if clip else ""
    parts.append(f'<path d="{d}" fill="none" stroke="currentColor" stroke-width="{S:.1f}" stroke-linecap="{cap}"{c}/>')

# --- k : fût séparé + chevron « < » d'un seul trait, sommet arrondi, coupé net en haut et en bas
def k(x):
    x0 = x + SB_ST; rect(x0, 0, S, ASC)
    GAPK = 0.16 * S                                  # respiration entre fût et chevron
    vx = x0 + S + GAPK + S / 2                       # axe du sommet du chevron
    vy = XH * 0.50
    W = 0.50 * XH                                    # chasse du chevron
    tx, by = vx + W, 0
    cid = f"clipk{len(clips)}"
    clips.append(f'<clipPath id="{cid}"><rect x="{x0+S+GAPK:.1f}" y="{-XH:.1f}" width="{W+S*2:.1f}" height="{XH:.1f}"/></clipPath>')
    up = (tx + 0.25 * W, XH + 0.25 * (XH - vy)); dn = (tx + 0.25 * W, -0.25 * vy)
    parts.append(f'<path d="M{up[0]:.1f},{-up[1]:.1f}L{vx:.1f},{-vy:.1f}L{dn[0]:.1f},{-dn[1]:.1f}" fill="none" stroke="currentColor" '
                 f'stroke-width="{S:.1f}" stroke-linejoin="round" clip-path="url(#{cid})"/>')
    return vx + W + S * 0.35 + SB_ST * 0.5

# --- a : un seul tuyau. Le fût monte de la ligne de base, se coude en haut à droite comme le r,
#     file vers la gauche, fait le tour de la panse et revient vers le fût.
import os
AVAR = int(os.environ.get("AVAR", "1"))
def a(x):
    Rb = XH / 2 - S / 2                              # rayon de l'axe de la panse
    ytop = XH - S / 2                                # axe du haut : plat, pile sur la hauteur d'x (comme le r)
    cy = XH / 2
    cx = x + SB_RD + S / 2 + Rb
    ax = cx + Rb + {1: 0.0, 2: 0.0, 3: 0.20 * S}[AVAR]   # axe du fût
    re = {1: 0.40 * XH, 2: 0.40 * XH, 3: 0.40 * XH}[AVAR] # rayon du coude haut-droit = celui du r
    re = min(re, ax - cx)
    # fin du tuyau : 1 = rejoint le fût (panse fermée) ; 2 = s'arrête avant le fût (ouverture en bas à droite) ; 3 = fermée, fût décalé
    end_deg = {1: -2.0, 2: 52.0, 3: -2.0}[AVAR]       # angle sous l'horizontale droite (en degrés)
    import math as _m
    ea = _m.radians(end_deg)
    ex, ey = cx + Rb * _m.cos(ea), cy - Rb * _m.sin(ea)
    d = (f"M{ax:.1f},0L{ax:.1f},{-(ytop-re):.1f}A{re:.1f},{re:.1f} 0 0,0 {ax-re:.1f},{-ytop:.1f}L{cx:.1f},{-ytop:.1f}"
         f"A{Rb:.1f},{Rb:.1f} 0 0,0 {cx-Rb:.1f},{-cy:.1f}A{Rb:.1f},{Rb:.1f} 0 0,0 {cx:.1f},{-(cy-Rb):.1f}"
         f"A{Rb:.1f},{Rb:.1f} 0 0,0 {ex:.1f},{-ey:.1f}")
    if AVAR in (1, 3):   # on prolonge jusque dans le fût pour une jonction franche
        d += f"L{ax:.1f},{-ey:.1f}"
    parts.append(f'<path d="{d}" fill="none" stroke="currentColor" stroke-width="{S:.1f}" stroke-linecap="butt" stroke-linejoin="round"/>')
    return ax + S / 2 + SB_ST * 0.75

# --- i-comète : exactement la gravure de la stèle
def i(x):
    x0 = x + SB_ST * 0.95; cx = x0 + CW / 2
    rect(x0, 0, CW, 22 * u, CW / 2); rect(x0, 28 * u, CW, 12 * u, CW / 2)
    parts.append(f'<circle cx="{cx:.1f}" cy="{-(54*u):.1f}" r="{8*u:.1f}"/>')
    return x0 + CW + SB_ST * 0.95

# --- r : un seul tuyau — fût qui monte et se coude vers la droite, coupes nettes
def r(x):
    x0 = x + SB_ST; ax = x0 + S / 2
    Rm = 0.40 * XH                                   # rayon de l'axe du coude (intérieur et extérieur arrondis)
    ytop = XH - S / 2                                # haut du tuyau plat, pile sur la hauteur d'x
    cy = ytop - Rm
    ext = 0.10 * XH                                  # petit bout droit après le coude
    parts.append(f'<path d="M{ax:.1f},0L{ax:.1f},{-cy:.1f}A{Rm:.1f},{Rm:.1f} 0 0,1 {ax+Rm:.1f},{-ytop:.1f}L{ax+Rm+ext:.1f},{-ytop:.1f}" '
                 f'fill="none" stroke="currentColor" stroke-width="{S:.1f}" stroke-linecap="butt"/>')
    return ax + Rm + ext + SB_RD * 0.9

def o(x):
    R = XH / 2 + OV; cx = x + SB_RD + R
    ring(cx, XH / 2, R, R - S)
    return cx + R + SB_RD

for fn in (k, a, i, r, o):
    x = fn(x)
WORD_W = x

MARK = ASC * 1.06; WS = float(__import__('os').environ.get('WS', '0.74')); GAP = 0.26 * ASC
def mark(mx, my, mid):
    s = MARK / 96
    return (f'<g transform="translate({mx:.1f},{my:.1f}) scale({s:.4f})"><mask id="{mid}"><rect width="96" height="96" fill="#fff"/>'
            f'<circle cx="48" cy="25" r="8" fill="#000"/><rect x="43.5" y="39" width="9" height="12" rx="4.5" fill="#000"/>'
            f'<rect x="43.5" y="57" width="9" height="22" rx="4.5" fill="#000"/></mask>'
            f'<rect width="96" height="96" rx="22" fill="currentColor" mask="url(#{mid})"/></g>')
defs = "<defs>" + "".join(clips) + "</defs>"
body = "\n  ".join(parts)
my = -(ASC / 2 + MARK / 2)                      # stèle : centre à y = -ASC/2
dy = -ASC / 2 + ASC * WS / 2                     # mot réduit (WS) et centré verticalement sur la stèle (boîte ligne de base → ascendante)
top = my; h = MARK
lock = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 {top:.1f} {MARK+GAP+WORD_W*WS:.1f} {h:.1f}" role="img" aria-label="Kairo" fill="currentColor">\n  '
        f'{defs}\n  {mark(0, my, "kairo-cut")}\n  <g transform="translate({MARK+GAP:.1f},{dy:.1f}) scale({WS:.4f})">\n  {body}\n  </g>\n</svg>\n')
word = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 {-ASC-OV:.1f} {WORD_W:.1f} {ASC+2*OV:.1f}" role="img" aria-label="Kairo" fill="currentColor">\n  '
        f'{defs}\n  {body}\n</svg>\n')
tag = f"-p{AVAR}"
open(f"kairo-lockup{tag}.svg", "w").write(lock); open(f"kairo-wordmark{tag}.svg", "w").write(word)
print(f"S={S} XH={XH:.0f} ASC={ASC:.0f} largeur={WORD_W:.0f}")
