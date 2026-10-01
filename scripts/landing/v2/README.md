# scripts/landing/v2 — pipeline des 4 maquettes « façon Resend, avec la stèle »

Sorties dans `mockups/landing/v2/` : `01-stele.html`, `02-cannelures.html`, `03-kairos.html`, `04-meandre.html`, `index.html`,
`assets/` (polices en data: URI, bundle three.js, images étalonnées, GSAP), `shots/` (captures + rapports).
Tout est reproductible : `./build.sh` refait tout ; chaque étape se relance seule.

| Étape | Commande | Rôle |
|---|---|---|
| Polices | `node fonts.mjs` | Inter (fichier local, OFL) + JetBrains Mono + Bodoni Moda (Google Fonts, sous-ensemble latin) → `assets/fonts.css` en data: URI (Chrome refuse les polices locales depuis `file://`). |
| Scène 3D | `node build-stele3d.mjs` | `scene.js` (scène de `app/src/components/landing/kairo-object.tsx` adaptée : fond transparent, drag + inertie, pause hors écran / onglet caché, DPR ≤ 1.75, reduced-motion = pose statique) → `assets/stele3d.js` (IIFE, three 0.186). |
| Poster | `POSTER_W=560 POSTER_H=720 node poster.mjs` | Première image de la boucle rendue par le Chrome local (GPU headless, `--use-angle=metal`) en PNG alpha → repli LCP quand WebGL manque. |
| Étalonnage | `uv run calibrate.py --bg v1 v2 v3 --stele <png> --poster <png> --grain` | Fonds ChatGPT : noir → `#05070F` (linéaire par canal, blanc intact) + grain seedé, AVIF/WebP 1×/2×. Stèle : détourage alpha (seuil, composantes, trous, dé-prémultiplication du halo, plume). Grain 128 px. Métadonnées `assets/calibrate.json`. Les fonds absents sont ignorés (les pages basculent sur leur version procédurale). |
| Pages | `node build-pages.mjs [fichier…]` | `pages/*.html` + `partials/` (tokens `shared.css`, nav, footer, waitlist, sections) + `data.json` (run du 25/09 et base du 26/09, provenance en tête) → HTML autonomes. |
| Captures | `node shoot.mjs [fichier…]` | 1440×900, 1920×1080, 390×844, page entière, captures au scroll (`data-scroll-shots` en px ou fractions), prefers-reduced-motion. |
| Vignettes | `uv run thumbs.py` | `assets/thumb-0N.webp` pour `index.html`. |
| Gates | `node check.mjs [fichier…]` | 0 erreur console, 0 requête en échec, pas de défilement horizontal, contraste mesuré sur le rendu (≥ 4.5:1, ≥ 3:1 en grand), texte ≥ 11 px, cibles ≥ 44 px, focus visible, images dimensionnées + alt, reduced-motion sans animation, poids → `shots/check-report.json`. |

Décisions d'implémentation notables : les pages épinglées (02, 03) laissent l'entrée du hero à GSAP (une animation CSS d'entrée fausse
les valeurs de départ capturées par un timeline scrubbé) et passent en version statique résolue sous 961 px, sous 700 px de haut ou en
mouvement réduit ; les captures « au scroll » sont prises au viewport (`captureBeyondViewport: false`).
