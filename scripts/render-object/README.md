# Rendu vidéo de la comète Kairo

Le pipeline bundle localement Three.js, ouvre `render.html` dans le Chrome déjà installé, rend 300 PNG déterministes en 1600×1600, puis les réduit en 400×400 avec `ffmpeg`. La rotation est calculée uniquement depuis l’index de frame. La scène reprend la sphère, les deux capsules, le marbre physique procédural, les RectAreaLight et la passe SMAA du composant temps réel. Il produit le MP4 H.264 sans audio, le poster JPEG, puis vérifie `ffprobe`, la boucle et la lisibilité de la marque.

Depuis la racine du dépôt, une seule commande refait tout :

```sh
./scripts/render-object/render.sh
```

Sorties :

- `app/public/landing/kairo-object.mp4`
- `app/public/landing/kairo-object-poster.jpg`

Pour vérifier quelques angles sans encoder la vidéo :

```sh
npm --prefix scripts/render-object run preview
```

Le mode preview et le rendu complet capturent 0°, 45°, 90°, 135°, 180°, 225°, 270° et 315°. Pour chaque image, le script mesure YAVG/YMAX (luminance Rec. 709 sur 0–255), la saturation HSV moyenne de la pierre, la proportion de pixels indigo, l’écart P90 − P10 et l’écart-type de luminance de la pierre, et confirme par segmentation que le disque, le tiret et le fût forment trois silhouettes séparées. S’y ajoute la **lisibilité du mouvement** : l’écart moyen absolu par pixel entre deux angles consécutifs (0→45, 45→90, … 315→0), restreint à l’union des pixels d’objet des deux images. C’est la mesure qui dit si la rotation se voit : un volume axisymétrique et lisse tourne sans rien changer à l’image, et aucune des autres mesures ne le signale.

Le contrôle échoue si une silhouette fusionne, si la saturation pierre atteint 18 %, si l’indigo sort de 3,5–5 %, si l’écart P90 − P10 tombe à 90 ou moins, si l’écart-type de luminance tombe à 38 ou moins, ou si une paire d’angles descend à 12/255 ou moins de mouvement. Les mesures sont écrites dans `scripts/render-object/angle-measurements.json` (`angles` par vue, `motion` par paire) ; les lignes de résumé sont imprimées avant l’échec éventuel, pour pouvoir régler sans relancer à l’aveugle.

Le script cherche Chrome dans les emplacements macOS/Linux usuels. Au besoin, préciser son chemin avec `CHROME_PATH=/chemin/vers/Chrome`.

## La même scène, deux copies

`scene.js` (rendu hors ligne) et `app/src/components/landing/kairo-object.tsx` (temps réel) contiennent la **même** scène en double : constantes de section, `carveStone`, shader du marbre et matériau sont identiques au caractère près, aux deux annotations de type TypeScript près. Toute modification doit être portée dans les deux, sinon la vidéo de repli et le hero divergent.

La démo autonome `mockups/landing/kairo-object.html` embarque le bundle du composant temps réel (aucune requête réseau). Après une modification du composant, la reconstruire :

```sh
./scripts/render-object/node_modules/.bin/esbuild mockups/landing/.kairo-object.entry.js \
  --bundle --minify --format=iife --jsx=automatic --platform=browser \
  --define:process.env.NODE_ENV='"production"' --outfile=/tmp/kairo-demo.js
```

puis remplacer dans le HTML le contenu entre `<script>` et `</script>` par ce fichier.
