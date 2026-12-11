# Logo Kairo — construction, proportions, usage

Décision de Ben du 13/10/2026 : lockup **« maison v9 »**. La stèle (symbole) ne change pas ; le mot « kairo » est
**dessiné à la main**, sans police ni licence (uniquement cercles, rectangles, traits), et reprend la gravure de la stèle.
Masters dans ce dossier ; dans l'app, `app/src/components/shell/brand.tsx` ; fichiers servis, `app/public/logo/`.

## 1. Le logo

- **Idée** : la stèle (carré arrondi) porte en réserve un **i-comète** — point, traînée, fût — le *kairos*, l'instant
  qui passe et qu'on attrape. Le même i-comète est le **i du mot** : le symbole et le nom sont une seule gravure.
- **Versions** : lockup horizontal (stèle + mot) · stèle seule (favicon, icônes, états vides) · mot seul (sidebar, à côté
  de la stèle). Pas de version empilée : le mot est trop large pour tenir sous la stèle.
- **Lettres** (une seule épaisseur de trait, 27 % de la hauteur d'x, coupes nettes) : **k** fût + chevron « < » séparé
  d'un seul trait au sommet rond · **a** un seul tuyau (le fût monte, se coude en haut à droite, fait le tour de la panse
  et revient) · **i** la gravure de la stèle, à l'identique · **r** un tuyau qui se coude vers la droite · **o** anneau.

## 2. Construction (unités du générateur, ligne de base y = 0)

| Grandeur | Valeur | En fraction de la stèle (H) |
|---|---|---|
| Hauteur de la stèle dans le lockup | 795 (= 1,06 × ascendante) | 1 H |
| Mot dans le lockup | réduit à **74 %**, **centré verticalement** sur la stèle (boîte ligne de base → ascendante) | — |
| Ascendante (k, point du i) | 750 (555 dans le lockup) | 0,698 H |
| Hauteur d'x | 510 (377 dans le lockup) | 0,475 H |
| Épaisseur de trait (toutes les lettres) | 137,7 (= 0,27 × hauteur d'x ; 102 dans le lockup) | 0,128 H |
| Fût du i-comète (= celui de la stèle) | 110,3 ; traînée 147,1 ; point r 98,1 (× 0,74 dans le lockup) | 0,103 H |
| Écart stèle → mot | 195 (= 0,26 × ascendante) | 0,245 H |
| Chasse du mot | 2 492,5 (1 844,5 dans le lockup) | 2,320 H |
| Lockup complet | 2 834,5 × 795 | ratio **3,565 : 1** |
| Mot seul (boîte, dépassement du o compris) | 2 492,5 × 769,3 | ratio **3,240 : 1** |

Dans l'app, la stèle et le mot sont deux SVG côte à côte, centrés (la sidebar replie le mot en rail) : **stèle 32 px →
écart 8 px → mot 23 px** (boîte du mot = 0,716 H) reproduit le lockup au pixel près (`globals.css`, `.brand`). Partout ailleurs, `<KairoLockup height={H}>`
(H = hauteur de la stèle) : connexion et accueil 28, pages légales et aide 22.

Régénérer les masters : `cd docs/brand && AVAR=1 WS=0.74 python3 build_wordmark.py` (écrit `kairo-lockup-p1.svg` et
`kairo-wordmark-p1.svg`, identiques aux masters à la ligne `<title>` près). Images de partage :
`node scripts/brand/share-images.mjs` (OG 1200 × 630 de l'app + aperçu GitHub 1280 × 640, Chrome headless, police
Overused Grotesk OFL en ligne).

## 3. Zone de protection et tailles minimales

- **Zone de protection** : la moitié de la hauteur de la stèle (½ H) de tous côtés, rien dedans. Elle suit l'échelle.
- **Tailles minimales à l'écran** : lockup **20 px** de haut (stèle 20, hauteur d'x du mot 9,5 : la nav de la landing) ·
  mot seul **14 px** de boîte · stèle seule **16 px** (favicon : `favicon.svg`, même dessin). En dessous, la gravure du i
  se bouche : on ne descend pas.
- Un seul réglage pilote tout : la hauteur. Jamais de largeur imposée (le ratio est fixe).

## 4. Couleur

Monochrome, toujours. Une seule encre, celle du texte de l'interface.

| Usage | Encre | Fichier |
|---|---|---|
| Fond sombre (app, landing, OG) | `#edeef2` (`var(--ink)`) | `kairo-lockup-dark.svg`, `kairo-wordmark-dark.svg` |
| Fond clair (README en mode clair, print) | `#0a0b0e` | `kairo-lockup-light.svg`, `kairo-wordmark-light.svg` |
| En ligne dans une page | `currentColor` | `kairo-lockup.svg`, `kairo-wordmark.svg`, `kairo-mark.svg` |

Stèle **pleine** (encre) avec le i-comète **en réserve** (la couleur du fond apparaît dans la gravure). Le favicon et les
icônes PWA sont la version autonome : stèle `#0a0b0e`, gravure `#edeef2` (lisible sur un onglet clair ou sombre).
Jamais de dégradé (l'ancien violet est mort), jamais de contour, jamais d'ombre.

## 5. Fichiers

| Fichier | Rôle |
|---|---|
| `docs/brand/kairo-lockup.svg` · `kairo-wordmark.svg` · `kairo-mark.svg` | masters (`currentColor`) |
| `docs/brand/kairo-lockup-{dark,light}.svg` · `kairo-wordmark-{dark,light}.svg` | couleurs posées, pour `<img>` et `<picture>` (README) |
| `docs/brand/github-social-preview.png` | aperçu social du dépôt, 1280 × 640 (à charger dans Settings → Social preview) |
| `docs/brand/build_wordmark.py` · `fonts/` | générateur du mot ; Overused Grotesk (OFL) pour le texte des images de partage |
| `app/public/logo/kairo-lockup.svg` · `kairo-lockup-light.svg` · `kairo-wordmark.svg` · `kairo-mark.svg` | servis par l'app (`currentColor` ; `-light` = fond clair) |
| `app/public/logo/og.png` | Open Graph / Twitter de l'app, 1200 × 630 |
| `app/public/logo/favicon.svg`, `favicon.ico`, `apple-touch-icon.png` | stèle seule (onglet du navigateur : coins arrondis transparents) |
| `app/public/logo/icon-192/512.png`, `mcp/public/*`, paquet ChatGPT | **fond plein bord à bord**, sans transparence (11/12) : le client arrondit lui-même ; une icône à coins transparents finit avec des coins blancs (claude.ai, lanceur Android). Dessinés par `mcp/scripts/icons.mts` (`npm run icons`), jamais à la main |
| `app/src/components/shell/brand.tsx` | `KairoLockup`, `KairoWordmark`, `KairoMark` (ids SVG uniques par instance) |

## 6. Règles d'usage

- Ne pas étirer, incliner, recolorer, ajouter d'effet ; ne pas changer l'écart stèle / mot ni la taille relative des deux.
- Ne jamais **taper** « kairo » dans une police pour remplacer le mot : seul le dessin fait foi (une police tierce =
  une licence et une autre lettre). Le wordmark en Bongkah du labo typo (13/10) est écarté.
- Le mot est toujours en bas-de-casse. La stèle reste carrée (rayon 22 / 96) ; en réserve, jamais en contour.
- Sur une photo ou un fond chargé : la version encre claire sur une plage calme, sinon pas de logo.
- Le i-comète seul (sans la stèle) n'est pas un logo : il n'apparaît que gravé dans la stèle ou comme i du mot.
- Les SVG en ligne portent des `id` (masque de la stèle, découpe du chevron) : **uniques par instance** (le composant
  React le fait avec `useId`) — deux logos sur une même page sans ça se parasitent.
