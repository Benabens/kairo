# scripts/landing — pipeline du hero « la déchirure »

Tout est reproductible et seedé : deux exécutions donnent les mêmes octets. Dépendances Python via `uv run`
(en-tête PEP 723 : pillow ≥ 11.2 pour l'AVIF, numpy, scipy) ; Node + puppeteer-core + Chrome local pour les
captures (les `node_modules` de `scripts/render-object` sont réutilisés, rien à installer).

```
./build.sh            # tout : assets → captures → gates
uv run stele.py       # étalonnage (noir → navy) + recadrage + AVIF/WebP 1×/2×   → assets/stele-*
uv run paper.py       # tuile grain/fibres 256 px 1×/2× + voile de ton              → assets/paper-*
uv run tear.py        # masque du trou, liseré, bord bas (masque + liseré)          → assets/hole-*, edge-*
node inline.mjs       # police + masques en data: URI (file:// refuse les URL CORS)   → assets/inline.css
node shoot.mjs        # captures 1440×900, 1920×1080, 390×844 (+ -full, -2x)        → mockups/landing/shots/
node check.mjs        # gates navigateur : réseau, poids, scroll, cibles, focus, reduced-motion, console
uv run verify.py      # gates pixel : stèle entière dans le trou, contraste sur le rendu, découpes de revue
```

Sorties intermédiaires (gitignorées) dans `.build/` : `stele-2x.png` (asset étalonné, utilisé par `tear.py` et
`verify.py`), `stele.json` / `tear.json` (géométrie), aperçus, `check/` (captures + `report.json` + `verify.json`),
`review/` (découpes à 100 % et 200 % pour juger le bord).

`noise.py` : bruits de valeurs / fBm / crêté / 1D périodiques (numpy + scipy), partagés par les scripts.
