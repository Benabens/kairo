# Brief — Hero landing Kairo : « la déchirure »

Run autonome, effort max. Ne t'arrête pas avant que tous les critères de la section 6 passent.
Tu ne poses pas de question : si un choix est ouvert, tranche, note-le dans le bilan.

## 1. Ce que Ben a décidé (non négociable)

- **L'objet du hero, c'est cette image** : `mockups/landing/assets/stele-source.png`
  (1671×941, rendu de la stèle i-comète en pierre avec lierre, sur fond presque noir, stèle
  placée à droite ~x 960–1260). On n'utilise PAS l'objet three.js pour cette version.
- **Palette landing** : **Deep Navy `#04123F`** couplé à un **sand** (à toi de fixer la teinte
  exacte, famille parchemin chaud, ex. autour de `#E7D8BC` ; décline 3–4 niveaux : papier,
  papier ombré, fibre claire du bord déchiré, encre). Pas d'autre couleur, sauf l'indigo
  Kairo en micro-accent si et seulement si ça sert.
- **Hero** : la surface est un **papier / rouleau ancien texturé couleur sand**. À droite, une
  **déchirure** — un trou arraché dans le papier — qui laisse apparaître la stèle, en
  profondeur, derrière. Référence de matière : le visuel « 5 Rich Fonts » (papier épais
  déchiré, bord irrégulier, fibres blanches arrachées, épaisseur visible, ombre portée du
  papier sur ce qui est dessous). Ici : papier sand, dessous = profondeur navy + stèle.
- **Structure strict Resend** : pill, H1, sous-titre, 2 CTA, l'objet. Rien d'autre dans le hero.
- **Typo : Inter partout** (+ JetBrains Mono si besoin de mono). Pas de police display.
  Auto-héberge Inter (woff2) dans `mockups/landing/assets/`, zéro requête réseau.
- **Le copy, c'est Ben qui l'écrit.** Mets des placeholders crédibles en longueur, clairement
  marqués (`data-copy="h1"` etc.), et centralise-les en haut du fichier pour qu'il les remplace.
  N'invente aucun claim, chiffre ou témoignage.
- Sous le hero : une seule section factice en **navy plein** (titre + 2 lignes placeholder),
  juste pour montrer la transition sand → navy. Idéalement le bas du papier est lui aussi
  déchiré et révèle le navy dessous : papier = surface, navy = ce qu'il y a derrière. C'est
  le système de la page entière.

## 2. Direction d'exécution (recommandée, tu peux faire mieux)

- Couches : (1) fond profond navy + stèle, (2) papier sand avec masque de trou, (3) texte.
- **Étalonnage de l'image** : son noir doit devenir le navy de la page (profondeur cohérente),
  la pierre garde ses tons chauds (elle dialogue avec le sand). Fais-le en amont (asset
  étalonné, ffmpeg/sips/sharp, script reproductible dans `scripts/landing/`), pas en filtre
  CSS runtime si possible. Recadre autour de la stèle.
- **Déchirure** : bord irrégulier multi-échelle (fBm / feTurbulence + displacement, seedé,
  déterministe), **liseré de fibres claires** légèrement décalé (le cœur du papier arraché),
  épaisseur, **ombre portée du papier sur la stèle** (côté lumière cohérent avec le rendu :
  key light à gauche-haut). Surtout pas un blob propre ni un cercle. Le trou doit encadrer
  toute la stèle (sphère + 2 barres + feuilles) sans la couper.
- **Texture papier** : grain + fibres + légères variations de ton, subtil ; lisible sous le texte.
  De préférence pré-rendue (WebP/AVIF 1× et 2×) par un script seedé, pour la perf et le LCP.
- **Profondeur** : parallaxe légère au pointeur (la stèle bouge de quelques px derrière le
  papier, le papier ne bouge pas) → on sent que c'est un trou. Désactivée si
  `prefers-reduced-motion`. Pas d'autre animation.
- Mobile : texte au-dessus, déchirure en dessous, stèle entière visible.

## 3. Skills à utiliser (tous installés dans ~/.claude/skills)

Lis les SKILL.md et applique-les, dans cet ordre :
1. Cadrage/design : `frontend-design`, `impeccable`, `premium-web-design`, `modern-web-design`,
   `ui-ux-pro-max`, `web-design-guidelines`.
2. Système : `design-system` (tokens landing), `responsive-design`.
3. Matière/profondeur si utile : `lightweight-3d-effects`.
4. Revue à chaque itération : `design-critique`, `styleseed-design-review`,
   `accessibility-review`. `ux-copy` uniquement pour la structure et la longueur des
   placeholders (pas de rédaction à la place de Ben).
Liste dans le bilan quels skills tu as réellement appliqués et ce que chacun a changé.

## 4. Contexte à lire

`DESIGN.md`, `context/BRAND-KAIRO.md`, `app/src/components/shell/brand.tsx` (logo : utilise le
vrai lockup Kairo dans la nav, en SVG inline, recoloré navy sur sand), `PRODUCT.md`.
Attention : `DESIGN.md` décrit l'**app** (dark bleu-gris). La landing a désormais sa propre
palette navy + sand décidée par Ben : n'édite pas les règles de l'app, crée
`context/DESIGN-LANDING.md` (tokens, couches, règles de la déchirure, do/don't).

## 5. Livrables

- `mockups/landing/hero.html` autonome (assets relatifs dans `mockups/landing/assets/`),
  s'ouvre en double-clic, zéro requête réseau.
- `scripts/landing/` : scripts reproductibles (étalonnage + recadrage image, texture papier,
  masque de déchirure).
- `context/DESIGN-LANDING.md`.
- Captures finales : `mockups/landing/shots/{1440,1920,390}.png`.
- **Pas d'intégration Next.js dans ce run** (on la fera après validation de Ben). Ne touche
  pas à `app/`. Ne supprime aucun fichier existant.

## 6. Critères de sortie (boucle jusqu'à ce que tout passe)

Captures via puppeteer-core + le Chrome local (déjà dans `scripts/render-object/node_modules`)
à 1440×900, 1920×1080, 390×844. Tu **regardes** chaque capture, tu critiques, tu corriges.
- Stèle entière dans le trou aux 3 tailles (vérifie par échantillonnage de pixels, pas à l'œil).
- Le bord se lit comme du papier arraché (fibres, épaisseur, ombre) à 100 % et en zoom 2× :
  si ça ressemble à un blob ou à un masque CSS, recommence.
- Contraste texte ≥ 4.5:1 (corps), ≥ 3:1 (grands titres/CTA), calculé et reporté.
- Pas de scroll horizontal à 390. Focus visible sur les CTA. Cibles ≥ 44 px.
- Poids total du hero ≤ 700 Ko, image principale en WebP/AVIF avec 1×/2×.
- `prefers-reduced-motion` respecté.
- Revue finale `design-critique` + `accessibility-review` sans point bloquant.

## 7. Fin de run

Ouvre le résultat pour Ben : `open -a "Google Chrome" ~/Projects/kairo/mockups/landing/hero.html`.
Bilan ≤ 15 lignes : ce qui a été fait, métriques des gates, choix tranchés, limites connues.
