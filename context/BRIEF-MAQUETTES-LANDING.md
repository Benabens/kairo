# Brief — 4 maquettes de landing Kairo « façon Resend, avec la stèle »

Run autonome, Fable 5.1 effort max. Tu ne poses pas de question : tu tranches, tu notes.
Objectif de Ben : des landings **ultra poussées techniquement, premium, zéro AI slop**,
dans l'esprit exact de resend.com, avec la stèle Kairo comme objet du hero.

## 1. Sources à lire d'abord (chemins absolus)

- `/Users/abensurbenjamin/Projects/kairo/context/LANDING-CONTENU.md` — **source de vérité du contenu**. Rien hors de ce fichier.
- `/Users/abensurbenjamin/Projects/kairo/design-refs/resend-hero-ref.png` — la référence de Ben. Va aussi voir **https://resend.com en vrai** (Puppeteer : hero, sections, rythme, drag du cube).
- `/Users/abensurbenjamin/Projects/kairo/PRODUCT.md`, `DESIGN.md`, `context/BRAND-KAIRO.md`, `app/src/components/shell/brand.tsx` (logo : vrai lockup Kairo en SVG inline).
- Objet 3D temps réel déjà fait : `mockups/landing/kairo-object.html` + `scripts/render-object/scene.js` (stèle en marbre, three.js, contre-rotation, drag).
- Images (dans `design-refs/`) : `stele-sans-herbes.png` (la stèle retenue, fond noir, 1672×941 ; si absente, `mockups/landing/assets/stele-source.png`), fonds `kairo-bg-v1-socle.png`, `kairo-bg-v2-cannelures.png`, `kairo-bg-v3-meandre.png` (1672×941, générés par ChatGPT). Pipeline d'étalonnage réutilisable : `scripts/landing/stele.py`.
- Contexte : `/Users/abensurbenjamin/Library/Mobile Documents/iCloud~md~obsidian/Documents/Brain/projet/Kairo/Audit design & AI slop - Kairo (2026-09).md` (identité : stèle-comète, métaphore de l'horizon).
- À NE PAS reprendre : `mockups/landing/hero.html` (papier déchiré, rejeté : « horrible »).

## 2. Décisions verrouillées (ne pas réinterpréter)

1. **Structure Resend.** Hero = pill, H1, sous-titre, 2 CTA, l'objet à droite. Rien d'autre dans le hero. Sous le hero : titres de section grands et légers, interlignage serré, 100-140 px entre sections, cartes quasi noires + hairline, **aucune ombre**, illustrations = **artefacts réels du produit** (log de scrape, décisions de la nuit, mur de sources — voir la table du fichier contenu). Nav fine, footer sobre.
2. **L'objet du hero = la stèle-comète** (disque + deux barres). Jamais de papier déchiré.
3. **Palette** : noir profond **légèrement bleuté** (famille du deep navy `#04123F` dans les ombres, jamais `#000` plat ni brun) + **sable** comme unique couleur chaude (lumière, accent, ≤ 2 usages d'accent par page). Aucune autre teinte, sauf chips sémantiques Gardé/Écarté très désaturés.
4. **Typo** : Inter (tout) + JetBrains Mono (données, logs). Auto-hébergées ou Google Fonts. **Exception autorisée par Ben : la maquette 04 seulement** met un serif display à fort contraste sur le H1 uniquement (pas Playfair, pas un choix réflexe — justifie-le).
5. **Français.** Copy du fichier contenu ; les textes [provisoire] portent `data-copy`.
6. **Honnêteté** : aucun chiffre, logo, témoignage, avatar ou « trusted by » inventé. Pas de stock photo.

## 3. Ce qui varie (4 axes max)

A. Traitement de la scène/fond · B. Rendu de la stèle · C. Signature d'interaction/motion · D. Typo du H1 (Inter vs serif, 04 seulement).

## 4. Les 4 maquettes — chacune une direction franche, pas 4 variantes tièdes

- **01 · Stèle** — *Le Resend le plus pur : la stèle est un objet vivant.* Stèle **three.js temps réel** (reprends la scène existante, marbre, contre-rotation), **drag pour la faire tourner avec inertie** exactement comme le cube de Resend, rotation idle lente. Fond : noir bleuté procédural avec la nappe de lumière au sol façon Resend (shader ou CSS), pas d'image. Fallback poster si WebGL absent.
- **02 · Cannelures** — *La lumière rase la colonne, le tri se raconte au scroll.* Fond `kairo-bg-v2-cannelures`, stèle en image compositée (même point noir, ombre/contact cohérents). Hero épinglé ; au scroll (GSAP ScrollTrigger) la lumière glisse le long des cannelures et le récit **4 439 → 44** se joue sur de vraies lignes d'offres qui se font écarter une à une, avec leur raison.
- **03 · Kairos** — *Le moment opportun : la nuit de travail de Kairo jusqu'au matin.* Fond `kairo-bg-v1-socle`, la stèle flotte au-dessus du socle. Le scroll fait passer la température de lumière de la nuit (navy) à l'aube (sable), en suivant la timeline du run nocturne (00:00 → 06:04) et en finissant sur le « rapport du matin ». Détail vivant : heure du prochain run.
- **04 · Méandre** — *La grecque comme système graphique.* Fond `kairo-bg-v3-meandre`, **H1 en serif display** (exception). Une ligne de méandre (SVG) se trace au scroll et relie les sections — le chemin à travers la recherche ; le mur de sources devient une frise.

## 5. Anti-slop (non négociable)

Pas de dégradés violet/bleu génériques · pas de glassmorphism partout · pas de grille de 3 cartes arrondies identiques · pas d'emojis en guise d'icônes · pas de phrases creuses · pas de badges de stack partout · pas de fond à particules · pas de centrage systématique · pas de police par réflexe (Inter est une décision de Ben, pas un réflexe) · pas d'eyebrows en capitales espacées comme grammaire de section · pas de barre latérale colorée sur les cartes · pas de glow néon · une idée forte par maquette, exécutée proprement · `prefers-reduced-motion` respecté · mobile correct.

## 6. Exigences techniques (« ultra poussé »)

- Étalonnage des images : le noir des fonds et de la stèle doit coller au noir de la page (aucun rectangle visible, bords fondus, grain léger pour masquer la faible résolution des fonds 1672 px). Scripts reproductibles dans `scripts/landing/`.
- 60 fps visés, animations sur `transform`/`opacity` seulement, WebGL mis en pause hors écran (IntersectionObserver) et quand l'onglet est caché, `devicePixelRatio` plafonné.
- LCP : image/poster du hero ≤ 250 Ko (AVIF/WebP), pas de CLS, fonts `swap`.
- Clavier complet, focus visible, contraste AA, cibles ≥ 44 px, `prefers-reduced-motion` → version statique propre.
- 0 erreur console. Aucun fichier de `app/` touché ; rien commité, rien déployé.

## 7. SKILLS — obligatoires

Invoque chacun **avec l'outil Skill AVANT le code concerné** ; applique-le sauf conflit avec une décision de Ben (Ben gagne, signale le conflit) :
`impeccable`, `premium-web-design`, `frontend-design`, `ui-ux-pro-max`, `web-design-guidelines`, `awwwards-animations`, `gsap-scrolltrigger`, `gsap-timeline`, `threejs-webgl`, `lightweight-3d-effects`, `responsive-design`, `accessibility-review`, puis **`design-critique` en dernier** : auto-revue sur captures de chaque maquette, corrige, recapture.

## 8. Livrables

Dans `/Users/abensurbenjamin/Projects/kairo/mockups/landing/v2/` :
- `01-stele.html`, `02-cannelures.html`, `03-kairos.html`, `04-meandre.html` — autonomes (CSS/JS inline, libs via CDN autorisées, assets relatifs dans `v2/assets/`).
- `index.html` comparatif (vignette, nom, concept, axes A-D, lien).
- Captures Puppeteer 1440×900, 1920×1080 et 390×844 de chaque maquette dans `v2/shots/` (plus 2-3 captures en cours de scroll pour 02, 03, 04).
- Fin de run : `open -a "Google Chrome" /Users/abensurbenjamin/Projects/kairo/mockups/landing/v2/index.html`.

## 9. Format de ta réponse finale

1. Les 4 noms + concept en une phrase + point fort.
2. **SKILLS** : une ligne par skill — invoqué oui/non, ce qu'il a changé concrètement.
3. Conflits entre skills et décisions de Ben, et comment tu as tranché.
4. Chiffres : recomptés (source) ou snapshot du 17/09.
5. Limites connues.
