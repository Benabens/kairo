# scripts/landing/v3 — pipeline de la landing v3 (direction 03 · Kairos, build final en maquette)

Sortie : `mockups/landing/v3/index.html` (autonome, assets relatifs dans `assets/`, captures dans `shots/`).
Aucun asset d'un générateur d'images : la stèle, le socle et l'ombre sont fabriqués en code (three.js), poster compris.

| Étape | Commande | Rôle |
|---|---|---|
| Polices | `node fonts.mjs` | Inter (fichier local, OFL) + JetBrains Mono → `assets/fonts.css` en data: URI (file://). |
| Scène 3D | `node build-stele3d.mjs` | `scene.js` → `assets/stele3d.js` (IIFE, three 0.186 depuis `scripts/render-object/node_modules`). |
| Poster | `node poster.mjs` puis `uv run --quiet poster.py` | Même scène rendue hors ligne (Chrome headless GPU, `still: true`) en PNG alpha 2×, puis AVIF/WebP 1×/2× ≤ 200 Ko. `--preview-only` = aperçus seuls (`shots/_preview-stele.png`, `shots/_zoom-stele.png`). |
| Captures | `node shoot.mjs` | 1440×900, 1920×1080, 390×844, 3 captures au scroll, page entière, reduced-motion → `shots/`. |
| Gates | `node check.mjs` | 0 erreur console, 0 requête en échec, pas de scroll horizontal, contraste mesuré sur le rendu, texte ≥ 11 px, cibles ≥ 44 px, focus, reduced-motion, poster ≤ 200 Ko, i/s → `shots/check-report.json`. |
| Tout | `./build.sh` | Enchaîne le tout. |

Provenance des chiffres : `data.json` (base Supabase lue le 27/09/2026 00:45, run GitHub Actions 36237016645 du 26/09/2026).
