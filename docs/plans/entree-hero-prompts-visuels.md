# Connexion, option 4 : prompts pour le visuel (NON RETENU)

> **Non retenu** (15/12) : Ben a choisi l'option 2, la même page que l'abonnement. L'emplacement du visuel est supprimé du code ; ces prompts restent pour mémoire.

Trois directions, prêtes à coller. Génère-en une ou plusieurs, garde la meilleure, donne-moi le fichier : il se pose en une ligne.

## Le cadre à respecter (déjà écrit dans chaque prompt)

Sur la page, la carte de connexion couvre **le tiers gauche** et le titre blanc est **en haut à droite**. Le sujet doit donc vivre **en bas à droite et au centre**, et le haut droit doit rester sombre et calme. Aucun texte, aucun logo dans l'image : les modèles les déforment.

| | Image | Vidéo |
|---|---|---|
| Format | 2560 × 1600 (16:10), WebP, 400 Ko max | 6 s, boucle parfaite, MP4 H.264, 1920 × 1200 ou 1920 × 1080, sans son, 3 Mo max |
| Téléphone | la même, recadrée au centre | la même |
| Si l'outil ne sait pas | demander du 3:2 ou du 16:9 en plus grande taille, je recadre | demander du 16:9, je recadre et je referme la boucle |

Envoie le fichier brut (PNG, MP4), je m'occupe de la conversion.

## 1 · La stèle en verre

La forme du logo de Kairo (un carré aux coins arrondis, dressé), en verre épais, lumière de studio.

**Image (ChatGPT Image)**

```
Product photograph of a single tall slab of thick optical glass standing upright on a black polished stone floor. The slab is a rounded square seen at a three-quarter angle, about 8 cm thick, with softly rounded corners and perfectly polished edges. Real studio lighting: one large softbox behind and to the right, cool periwinkle blue (#8E9BFF), and one narrow strip light low on the left giving a thin warm gold line (#E0B15A) along a single edge. Inside the glass, natural refraction and a faint caustic falling on the floor. Deep near-black navy background (#05060B), no horizon line, light falloff to black.

Composition: landscape 16:10. The slab sits in the lower right half of the frame, its base cropped by the bottom edge. The left third is almost black and empty. The upper right is dark, smooth and empty, for white text.

Shot on medium format, 100 mm lens, f/8, sharp front edge, subtle film grain. Real materials, physically correct reflections. No text, no logo, no letters, no particles, no lens flare, no bokeh dots, no neon, no smoke, no people.
```

**Vidéo (Veo, à partir de l'image retenue)**

```
Locked-off camera, no cut, no zoom. Only the light moves: the periwinkle softbox reflection slides slowly across the face of the glass from left to right, and the caustic on the floor drifts with it, then both return to exactly where they started. The slab does not move. 6 seconds, the last frame is identical to the first frame for a seamless loop. No sound, no text, no particles.
```

## 2 · La lame d'acier, en macro

La lame de la landing, photographiée de si près qu'elle devient un paysage.

**Image (ChatGPT Image)**

```
Extreme macro photograph of the edge of a forged steel blade, seen almost flat along its length, running diagonally from the lower left to the middle right of the frame. Dark hand-finished steel with very fine, real grinding lines that follow the length of the blade. The sharpened edge is one razor-thin line of white light, turning warm gold (#E0B15A) toward the right. The broad side of the blade picks up a soft periwinkle reflection (#8E9BFF) that fades to black. Very shallow depth of field: the middle of the blade is tack sharp, both ends melt out of focus.

Composition: landscape 16:10. The blade stays in the lower half. The left third is very dark. The upper right is a smooth, empty, near-black navy (#05060B), for white text.

Macro lens 100 mm, focus stacked only on the central section, single large softbox, dark field lighting, fine film grain. Photographic, not illustrated. No text, no engraving, no logo, no handle, no hands, no water drops, no sparks, no blood, no lens flare.
```

**Vidéo (Veo, à partir de l'image retenue)**

```
Locked-off macro shot, no cut. The blade is still. A single soft highlight travels slowly along the sharpened edge from left to right and leaves the frame, then the light settles back to exactly the first frame. Focus stays locked. 6 seconds, seamless loop, first and last frames identical. No sound, no text, no sparks, no particles.
```

## 3 · La matière sombre

Pas d'objet : une surface, et une lueur pervenche et or qui la fait exister.

**Image (ChatGPT Image)**

```
Close photograph of a large sheet of heavy black silk satin lying in a few broad, slow folds, lit from a very low angle. The fabric is real: you can just see the weave on the brightest ridge. Two lights only: a wide periwinkle blue light (#8E9BFF) grazing the folds from the right, and a small warm gold light (#E0B15A) catching one single ridge near the bottom center. Everything else falls to near-black navy (#05060B). Calm, heavy, expensive, like a still life for a watch brand.

Composition: landscape 16:10. The lit folds run through the lower right half of the frame. The left third is almost black. The upper right is smooth and dark, for white text.

Medium format, 80 mm lens, f/5.6, soft natural contrast, fine film grain. Photographic cloth, not a 3D gradient, not liquid, not an aurora. No text, no logo, no objects, no glitter, no particles, no rainbow colors.
```

**Vidéo (Veo, à partir de l'image retenue)**

```
Locked-off camera, no cut. The heavy silk moves almost imperceptibly, one slow breath of air passing under the folds from right to left, then it settles back exactly to the first frame. The two lights do not change. 6 seconds, seamless loop, first and last frames identical. No sound, no text, no particles.
```

## Comment juger un résultat avant de me l'envoyer

- Le haut droit est-il assez sombre et vide pour un grand titre blanc ?
- À gauche, y a-t-il quelque chose d'important ? La carte le cachera.
- En zoomant à 100 %, est-ce encore une photo, ou une image lisse et plastique ? Si c'est lisse, relance.
- Vidéo : la dernière image tombe-t-elle sur la première ?

## Pour poser le fichier (agent)

1. Convertir vers `app/public/entree/visuel.webp` (`scripts/entree-visuel/encoder.mjs <source> app/public/entree/visuel.webp 2560 80`) et, pour une vidéo, `visuel.mp4` (H.264, sans piste son, `+faststart`).
2. Remplir `VISUEL` dans `app/src/components/onboarding/entry-hero/hero-visuel.tsx`.
3. Vérifier le titre et la carte à 1440, 1280 et 390 ; régler les voiles dans `.eh-slot::after` (`app/src/styles/entry-hero.css`).
