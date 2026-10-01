#!/usr/bin/env bash
# Pipeline complet des maquettes v2 : polices → bundle three.js → poster → étalonnage des images → pages → captures → vignettes → gates.
set -euo pipefail
cd "$(dirname "$0")"
ROOT="$(cd ../../.. && pwd)"
STELE="$ROOT/design-refs/stele-sans-herbes.png"; [ -f "$STELE" ] || STELE="$ROOT/mockups/landing/assets/stele-source.png"
node fonts.mjs
node build-stele3d.mjs
POSTER_W=560 POSTER_H=720 node poster.mjs
uv run --quiet calibrate.py --bg v1 v2 v3 --stele "$STELE" --poster "$ROOT/mockups/landing/v2/assets/stele-poster.png" --poster-h 720 --grain
node build-pages.mjs
node shoot.mjs
uv run --quiet thumbs.py
node build-pages.mjs index.html
node check.mjs
