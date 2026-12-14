#!/bin/zsh
# Refait les images de l'option 3 de la connexion (app/public/entree/produit-*.webp), à relancer quand
# l'écran « Aujourd'hui » change. Il faut Blender, PLAYWRIGHT et CHROME (voir capturer.mjs), et l'app en démonstration :
#   cd app && DEV_SKIP_AUTH=true npx next dev -p 3031    puis    scripts/entree-visuel/rendre.sh http://127.0.0.1:3031
set -e
cd "${0:A:h}"
T=$(mktemp -d); OUT=../../app/public/entree
node capturer.mjs "${1:?adresse de l app}" "$T"
blender -b -P dalle.py -- "$T" "$T/bureau.png" bureau.json
blender -b -P dalle.py -- "$T" "$T/mobile.png" mobile.json
node encoder.mjs "$T/bureau.png" $OUT/produit-2560.webp 2560 82
node encoder.mjs "$T/bureau.png" $OUT/produit-1440.webp 1440 84
node encoder.mjs "$T/mobile.png" $OUT/produit-mobile.webp 1080 82
