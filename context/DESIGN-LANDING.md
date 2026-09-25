# Design — landing Kairo (« la déchirure »)

Système visuel de la **landing** (`mockups/landing/hero.html`, puis l'intégration Next.js après validation).
Il est distinct de `DESIGN.md`, qui décrit l'**app** (dark bleu-gris façon Linear) : rien ici ne s'applique à l'app,
et inversement. Décisions de Ben (brief `context/BRIEF-HERO-DECHIRURE.md`) : palette navy + sand, hero =
papier déchiré qui révèle la stèle, structure Resend, Inter partout, le copy est écrit par Ben.

## Le système en une phrase

**Le papier est la surface, le navy est ce qu'il y a derrière.** Toute la page est une feuille de papier sand posée
sur une profondeur navy ; quand on veut montrer quelque chose « en dessous » (la stèle, la section suivante), on
déchire le papier. Il n'y a pas de cartes, pas de dégradés décoratifs, pas de glow : la matière fait le travail.

## Couleurs (tokens, `:root` de hero.html)

| Token | Valeur | Rôle |
|---|---|---|
| `--navy` | `#04123F` | la profondeur (fond de page, cavité, section suivante, CTA primaire) |
| `--navy-2` | `#0B1F5C` | survol du CTA primaire, seul « autre navy » |
| `--sand` | `#E7D8BC` | le papier (fond du hero, texte sur navy) |
| `--sand-2` | `#D9C7A6` | papier ombré (tons sombres du grain, `paper.py`) |
| `--fiber` | `#F7F1E4` | fibre claire : la pâte du papier arraché, uniquement dans les liserés |
| `--ink` | `#04123F` | encre = navy. Titres, pill, nav, CTA secondaire |
| `--ink-2` | `#363F63` | encre atténuée (sous-titre) : navy mêlé de papier |
| `--on-navy` / `--on-navy-2` | `#E7D8BC` / `#B9AE94` | texte principal / secondaire sur navy |

Pas d'autre couleur. L'indigo Kairo de l'app n'est **pas** utilisé sur la landing (rien ne le justifiait : la seule
« couleur » est la pierre chaude de la stèle). Le noir de l'image source est étalonné vers `--navy` (`stele.py`) : la
cavité et la stèle partagent exactement le même fond, aucune jonction visible.

Contrastes mesurés sur le rendu (papier texturé, pire centile) : ink 11.3:1, ink-2 6.4:1, sand sur navy 12.9:1,
on-navy-2 8.2:1. Bordure du CTA secondaire (`--line`, navy 60 %) 4.3:1 ≥ 3:1.
Poids du hero (fichiers réellement chargés) : 408 Ko à DPR 1, 434 Ko à DPR 2 (budget 700 Ko) ; la stèle est
en AVIF 1×/2× (17 / 40 Ko) avec repli WebP.

## Typographie

Inter variable auto-hébergée (`assets/inter-latin-wght.woff2`, sous-ensemble latin, 48 Ko, licence OFL jointe),
`font-display: swap`, zéro requête réseau. Pas de police display, pas de mono (aucun besoin sur le hero).
**Contrainte `file://`** : ouvert en double-clic, Chrome charge les polices et les `mask-image` en mode CORS et les
refuse (origine `null`) ; la maquette les embarque donc en `data:` URI dans `assets/inline.css` (généré par
`scripts/landing/inline.mjs`). Servie en http (Next.js), cette indirection devient inutile : on pourra revenir aux URL.

| Rôle | Taille | Poids | Détails |
|---|---|---|---|
| H1 | `clamp(2.5rem, 1.5rem + 3.3vw, 4.5rem)` (40 → 72 px) | 650 | interligne 1.04, lettrage −0.028em (plancher −0.04), `text-wrap: balance`, ≤ 15ch |
| Sous-titre | 17 → 19 px | 430 | interligne 1.55, ≤ 46ch, `--ink-2` |
| Pill | 13 px | 560 | lettrage +0.01em, point de 6 px, bordure navy 45 % |
| CTA | 15 px | 600 | hauteur 48 px, rayon 10 px |
| Nav | 15 px | 520 | lockup Kairo n°16 en SVG inline, `currentColor` = navy, 26 px de haut |
| H2 section | 28 → 44 px | 640 | sand sur navy |

## Couches (de bas en haut)

1. **Profondeur** — `body` navy. Tout ce qui n'est pas papier est navy.
2. **Papier** — `.paper` : `--sand` + tuile grain/fibres 256 px (`paper-{1x,2x}.webp`, `image-set`) + voile de ton
   non répété (`paper-shade.webp`, brun-ombre alpha ≤ 0.10) + vignette radiale de vieux papier (≤ 10 %). Son bas est
   **arraché** : masque d'union (`mask-composite: add`, le défaut) d'un aplat et de la bande `edge-mask.webp`
   (alpha = papier, 2048×160 CSS, tuilable en x).
3. **Cavité** — `.cavity` posée SUR le papier, fond navy, découpée par `hole-mask.webp` (alpha = trou). Elle contient
   la stèle (`<picture>` AVIF/WebP, 1× 384×722 + 2×), à la géométrie exacte de `tear.py` (84 % de la hauteur, centrée).
4. **Liserés** — `hole-rim.webp` (sur la boîte du trou) et `edge-rim.webp` (bande du bas) : ombre portée du papier
   dans la cavité, occlusion de contact, cœur de fibres claires, duvet et touffes, tranche d'épaisseur, galbe.
   Ils se posent au-dessus de la cavité ET du papier.
5. **Texte** — nav, pill, H1, sous-titre, 2 CTA. Rien d'autre dans le hero.

## Règles de la déchirure (`scripts/landing/tear.py`, tout est seedé)

- **Forme** : polygone de 13 sommets autour de la silhouette de la stèle (rayons dilatés de 72 px @2×, irréguliers),
  puis déplacement de milieu fractal (rugosité sage aux grandes échelles → de longs rips presque droits ; plus rugueux
  aux échelles fines ; rares accrocs ×2–3 aux échelles moyennes), puis 7 fissures triangulaires qui mordent dans le
  papier. **Jamais** de cercle, d'ellipse, de blob lissé, ni de `feTurbulence` runtime.
- **Le trou encadre toute la stèle** : zone protégée de 40 px @2× autour de la silhouette (sphère, barres, feuilles),
  sommets réparés hors de cette zone, marge minimale réelle rapportée dans `.build/tear.json` (44,7 px @2×) et
  vérifiée sur le rendu aux 3 tailles par `verify.py` (aucun pixel de papier dans la silhouette, anneau de navy autour).
- **Lumière** : key light haut-gauche (celle du rendu de la stèle). Donc : l'ombre du papier tombe dans la cavité le
  long des bords **haut et gauche** du trou et **sous** le bord bas ; la tranche est claire sur les bords tournés vers
  la lumière (bas / droite du trou), sombre sur les autres.
- **Matière du bord** : cœur de fibres claires de largeur très variable (2–18 px @2×, touffes aux accrocs), strié en
  travers du bord ; duvet par plages (pas partout) ; touffes de fibres discrètes, courtes, alpha dégressif ; tranche
  d'épaisseur d'environ 1 px CSS ; léger galbe du papier sur 20 px. Les tailles sont pensées pour **survivre au
  sous-échantillonnage** (à 1440×900 / DPR 1 la boîte est rendue à 0,36× de l'asset).
- **Profondeur** : parallaxe au pointeur, la stèle seule bouge (≤ 10 px), le papier et les liserés ne bougent jamais.
  Coupée si `prefers-reduced-motion` ou sans pointeur fin (tactile). Aucune autre animation (pas d'entrée, pas de
  scroll-reveal). Les CTA ont une transition de fond de 150 ms, désactivée en mouvement réduit.

## Responsive

- ≥ 900 px : texte à gauche (≤ 680 px), trou à droite, `--tear-h = clamp(560px, 100svh − 260px, 880px)`, ratio 0,6.
  Le hero fait au moins 100svh et montre son bord bas déchiré dans le premier écran à 1440×900 et 1920×1080.
- < 900 px : texte au-dessus, déchirure en dessous (`min(100 %, 420px)`, ratio 3/5), stèle entière visible,
  CTA en pleine largeur (empilés < 420 px). Aucun défilement horizontal (`overflow-x: clip`, masques en `%`).
- Cibles ≥ 44 px partout (nav 44, CTA 48). Focus : anneau navy 2 px décalé de 3 px (sand sur navy dans la section
  suivante). Lien d'évitement vers `#main`.

## Do / Don't

**Do**
- Garder les 5 éléments du hero et rien d'autre (structure Resend). Le copy vient du bloc `COPY` en tête de fichier.
- Toute nouvelle « révélation » de la page passe par une déchirure du papier (même pipeline : masque + liseré cuits).
- Étalonner les images vers `--navy` en amont (`stele.py`), jamais par filtre CSS.
- Re-générer les assets par les scripts (`scripts/landing/build.sh`) — aucun asset retouché à la main.

**Don't**
- Pas de dégradé décoratif, pas de glow, pas d'ombre CSS large sous le papier, pas de glassmorphism.
- Pas de bord de déchirure en CSS (`clip-path`, `feTurbulence`, `border-image` bricolé) : ça lit « masque ».
- Pas de police display, pas d'eyebrow capitales tracké, pas de « 01 / 02 / 03 », pas de cartes.
- Pas d'indigo « parce que c'est la marque » : la marque, ici, c'est la stèle et le papier.
- Ne pas laisser la stèle approcher le bord du trou : la zone protégée est une règle, pas un réglage.
