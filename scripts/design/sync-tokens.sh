#!/usr/bin/env bash
# Copie la SOURCE UNIQUE des tokens (app/src/styles/tokens.css) vers la landing.
# La landing est une maquette autonome : elle ne peut pas importer le fichier de l'app
# (servie hors de app/, ouverte en file:// ou depuis un labo http). On synchronise donc
# une copie, avec un en-tête qui interdit de l'éditer. À relancer après toute édition des tokens.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
SRC="$ROOT/app/src/styles/tokens.css"
for DEST in "$ROOT/mockups/landing/v3/assets/kairo-tokens.css"; do
  mkdir -p "$(dirname "$DEST")"
  { echo "/* COPIE GÉNÉRÉE par scripts/design/sync-tokens.sh — source : app/src/styles/tokens.css. NE PAS ÉDITER ICI. */"; cat "$SRC"; } > "$DEST"
  echo "→ $DEST"
done
