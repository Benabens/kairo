# Kairo — socle commun app ⇄ landing

Un seul système, deux registres. L'**app** (registre *product* : l'outil s'efface devant la tâche) et la **landing**
(registre *brand* : le design est le produit) partagent **les mêmes tokens**, la même typo, les mêmes couleurs de
base, les mêmes rayons, la même voix. La landing a le droit d'être plus expressive sur **un** point : sa scène
(la stèle three.js, le noir bleuté sur lequel elle est étalonnée, le sable de sa matière). Tout le reste est commun.

Écrit le 28/09/2026 (passe UX n°2, `docs/audit-ux-2026-09-v2.md`). `DESIGN.md` reste la description détaillée de
l'app (composants, layout, glossaire) ; ce fichier dit ce qui est **partagé** et où ça vit.

## 0. Logo

Un seul logo pour l'app et la landing : le lockup **« maison v9 »** (décision de Ben du 13/10/2026). La stèle (carré arrondi,
i-comète gravé en réserve) est inchangée ; le mot « kairo » est dessiné à la main — aucune police, aucune licence — et son i
est la gravure de la stèle. Monochrome, encre de l'interface (`var(--ink)` sur fond sombre, `#0a0b0e` sur fond clair).
Proportions fixes : stèle 1 H → écart 0,245 H → mot à 74 %, centré (ascendante 0,698 H, hauteur d'x 0,475 H) ; lockup 3,565 : 1.
Dans l'app : `KairoLockup` (connexion 28, pages légales 22), `KairoMark` + `KairoWordmark` dans la sidebar (32 / 8 / 23),
`KairoMark` seul dans les états vides. Sur la landing : le même mot en ligne dans les écrans de l'app
(`mockups/landing/v3/brand/`). Tout le reste — construction, zone de protection, tailles minimales, fichiers, images de
partage — est dans `docs/brand/LOGO.md`.

## 1. Source unique des tokens

`app/src/styles/tokens.css` — importé par `app/src/app/globals.css` (`@import "../styles/tokens.css"` juste après
Tailwind) et **copié** vers la landing par `scripts/design/sync-tokens.sh` → `mockups/landing/v3/assets/kairo-tokens.css`
(en-tête « COPIE GÉNÉRÉE, ne pas éditer »). La landing ne peut pas importer le fichier de l'app (maquette autonome,
ouverte en `file://` ou servie depuis un labo), d'où la copie. **Règle : on édite la source, on relance le script.**

**Deux thèmes (17/10/2026, refonte « Kravio »).** Le fichier porte le sombre (`:root`, défaut) et le clair
(`:root[data-theme="light"]`, mêmes noms, autres valeurs : page 98,4 %, cartes blanches, encres ≥ 4,5:1, accent périwinkle
assombri). Un composant ne lit QUE des tokens : il n'a jamais à savoir quel thème est posé. Deux tokens nouveaux, présents
dans les deux thèmes : `--bg-inset` (en-têtes de segment, corps des colonnes du Pipeline en clair) et `--glass-ink-active`
(texte de l'item actif du menu verre). La landing reçoit le bloc clair par la copie mais ne pose jamais `data-theme` : il y est inerte.
Détail et mesures : `DESIGN.md` › Theme, `docs/refonte/contrastes.txt`.

Le fichier ne contient que des tokens **indépendants de la taille de racine** : l'app a `1rem = 10px`
(`--fs-root` 62.5 %), la landing `1rem = 16px`. Les tailles de police sont donc propres à chaque surface (§ 3).

| Famille | Tokens | App | Landing |
|---|---|---|---|
| Fonds | `--bg-app` 15 % · `--bg-side` 17 % · `--bg-panel` 20.2 % · `--bg-card` 23 % · `--bg-raised` 26.5 % · `--bg-inset` 17 % (oklch, hue 264 ; clair : 98,4 / 97,1 / blanc / blanc / blanc / 97,1) | tels quels | **scène** `--bg` #07080c, `--bg-2` #0b0d12, `--bg-3` #0c0e14 (le poster et les halos sont étalonnés dessus) — voir labo, décision 8 |
| Lignes | `--line` 28 % · `--line-soft` 24 % · `--line-strong` 35 % · **`--field-line` 55 %** (clair 62 % : bord des champs, ≥ 3:1) | tels quels | tels quels (`--line-2` = `--line-strong`) ; `--field-line` oklch(46 %) pour le bord du champ e-mail (≥ 3:1, WCAG 1.4.11) |
| Textes | `--ink` 95 % · `--ink-2` 78.5 % · `--ink-3` 64.5 % · `--ink-4` 60 % | règle de contraste dans le fichier | `--muted` = `--ink-3`, `--muted-2` = `--ink-4` ; l'encre chaude #edebe6 a disparu |
| Accent | `--accent` périwinkle oklch(66 % .155 274) + bright / solid / soft / line / ink | actions, sélection, focus | **pas encore** : la landing garde le sable `--sand` #d6c19a sur la scène et les CTA — c'est la décision 3 du labo |
| Sémantique | `--danger` · `--warn` · `--ok` ; paliers `--score-*` ; statuts `--st-*` ; groupes `--grp-*` | tels quels | `--keep` = `--ok` (coches du log), `--danger` sur un champ invalide |
| Rayons | `--r-0` 4 · `--r-1` 6 · `--r-2` 8 · `--r-3` 10 · `--r-4` 12 (14 jusqu'au 17/10) · **`--r-pill` 999** | boutons/champs `--r-2`, cartes kanban `--r-3`, cartes d'écran/panneaux/modal `--r-4`, compteurs `--r-pill` | nav-link `--r-1`, CTA de nav et badge `--r-2`, log `--r-4` ; **la pilule du formulaire waitlist (`--r-pill`) est la seule pilule** (décision v3 de Ben) |
| Ombres | `--sh-1` 1/2 · `--sh-2` 4/12 · `--sh-3` 12/32 | surfaces flottantes seulement | aucune (la scène porte la sienne) |
| Mouvement | `--ease` (ease-out-quint) · `--t-fast` 120 · `--t-med` 190 · `--t-page` 200 · `--t-enter` 220 · `--t-modal` 180 · `--t-stagger` 26 · **`--t-sort` 160** · interrupteur : `--ease-spring` (ressort échantillonné), `--t-switch` 320, `--t-switch-lag` 35, `--t-press` 80 | CSS seulement, transform/opacity | `--t` = `--t-med` pour les survols ; GSAP pour l'entrée du hero et les révélations (une seule fois, `expo.out`) |
| Z-index | `--z-sticky` 2 · `--z-nav` 10 · dropdown 30 · drag 40 · overlay 50 · modal 60 · cmdk 70 · toast 80 | | `--z-nav` pour la nav sticky et le dock, `--z-skip` 20 local |
| Polices | `--font-ui` (Inter, `--font-inter`) · `--font-mono` (JetBrains Mono, `--font-jbmono`) | `next/font` pose `--font-inter`/`--font-jbmono` | `fonts.css` (auto-hébergé) + `--font-inter:"Inter"` et `--font-jbmono:"JetBrains Mono"` posés dans son `:root` |
| Verre dépoli | `--glass-bg` noir 35 % · `--glass-bg-fallback` opaque 92 % · `--glass-line` blanc 10 % · `--glass-blur` 10 px · `--glass-ink` blanc 78 % · `--glass-ink-strong` · `--glass-hover` 8 % · `--glass-active` 14 % | GlassMenu (§ 4) | GlassMenu (§ 4) |

**DA « AIApply » (choix de Ben du 26/10, branche `ux-aiapply`, PR #84, pas encore fusionnée — `docs/refonte-aiapply/RAPPORT.md`).**
Sur la branche : sombre transposé (hue 270, surfaces plates, thème d'ouverture) et clair fidèle à la référence ; accent =
le périwinkle de Kairo (inchangé). Tokens ajoutés, présents dans les deux thèmes : `--bg-canvas` (fond derrière la
sidebar et la page), `--go` / `--go-solid` / `--go-solid-h` / `--go-ink` (« Postuler »), `--badge` / `--badge-ink`
(pastilles = l'accent), `--bg-active` (entrée courante de la sidebar), `--r-5` 16, `--font-code` (JetBrains Mono, le code seul) ; `--r-4` 12 → 14, `--side-w` 216 ;
`--font-ui` et `--font-mono` = **Outfit** (chiffres compris ; Inter n'est plus chargée). La landing ne reçoit rien tant
que `scripts/design/sync-tokens.sh` n'est pas relancé (exprès : elle est en ligne) ; `--font-outfit` n'y existe pas.

## 2. Couleur : une seule règle de contraste

4.5:1 mesuré sur le rendu (fonds composés, opacités cumulées), pas sur les tokens. `ink-4` ne se pose que sur
`bg-app` / `bg-side` / `bg-panel` ; sur `bg-card` et `bg-raised` le texte descend au plus à `ink-3` ; sur une rangée
sélectionnée (`accent-soft`), à `ink-2`. Les séparateurs « · » et « / » en `line-strong` sont décoratifs (exemptés).
Les composants non textuels (bords de champ, anneaux de focus) tiennent 3:1. Contrôles désactivés : exemptés.

Accent : périwinkle ≤ 10 % de la surface (actions primaires, sélection, focus, lien de titre au survol). Le sable de la
landing est une **matière** (stèle, HUD, chiffre 62), pas une couleur d'interface — sauf décision contraire de Ben sur
les CTA (labo, décision 3).

## 3. Typographie

Inter (UI, `cv05` + `ss01` dans l'app) + JetBrains Mono (scores, dates, compteurs, raccourcis, log). Pas de police display.

| | App (`1rem = 10px`, +8 % ≥ 1440, +12 % ≥ 1728) | Landing (`1rem = 16px`) |
|---|---|---|
| Échelle | 11 · 11.5 · 12 · 12.5 · 13 · 13.5 · 14 · 14.5 · 17 · 21 · 22 (h1) · 26 (score) | 12 (mono, légendes) · 13 · 14 (nav, liens) · 15 · 16 (corps) · 17 (paragraphes de section) · lead 16→18 · h2 32→48 · h1 44→72 (`clamp`) |
| Poids | 500 courant · 600 titres · 650 h1 | 400 corps · 500 titres et boutons (**jamais bold**, décision de Ben) |
| Lettrage | ≥ −0.02 em | h1 −0.04 em = le plancher ; h2 −0.03 |
| Plancher | 11 px pour tout texte porteur d'information (initiales décoratives exemptées) | 12 px |
| Titres de section | casse normale 13/600/`ink-2` ; les capitales espacées sont réservées aux badges | casse normale ; les légendes `.caption` en capitales mono sont le seul emploi (3 sur 5 sections — labo, décision 7) |

## 4. GlassMenu — le menu « verre dépoli », unique exception

Décision explicite de Ben (28/09, `design-refs/app-ui/menu-verre-depoli.md`) : le **seul** glass de Kairo. Un
sélecteur de vue, rare et « précieux » : pilule sombre (noir 35 %, flou 10 px, filet blanc 10 %, rayon `--r-4`), items en
texte seul « 1 · Nom » (le chiffre est un **raccourci clavier réel**), item actif blanc 14 % au rayon `--r-2`.

- **App** : `components/shell/glass-menu.tsx` + `.glass-menu` dans `globals.css`. C'est le sélecteur d'espace de la
  topbar (« 1 · Stages 2 · Jobs 3 · Programmes ») ; touches 1/2/3 hors saisie, fiche fermée, écrans à espace
  (Aujourd'hui, Inbox, Pipeline). ≤ 640 px : dock fixe bas-centré (la référence de Ben), les pages réservent 92 px en bas.
  Placement sur ordinateur : décision 1 du labo (topbar / dock bas / dock vertical droit).
- **Landing** : un seul emplacement, le dock de sections (« 1 · La nuit 2 · Décisions 3 · Sources »), fixe bas-centré,
  visible une fois le hero passé, item actif suivi par IntersectionObserver, touches 1/2/3. Au téléphone c'est la seule
  navigation de sections (les liens secondaires de la nav sont masqués < 900 px).
- Contraste : texte 78 % → 9:1 sur `bg-app`, ≥ 4.5:1 mesuré sur le rendu de la landing. Repli `@supports` sans
  `backdrop-filter` : fond opaque 92 %. Mouvement réduit : seules des transitions de couleur, coupées par la règle globale.
- Interdit : en faire une grammaire (pas de cartes en verre, pas de topbar en verre, pas de modal en verre).

## 5. Voix et glossaire (communs)

Tutoiement, français, direct. **Un mot par objet** : *signal* (pas encore trié) · *offre* (l'objet) · *annonce* (la page
d'origine) · *candidature* (carte du Pipeline) · *contact* · *organisation* (réseau) / *entreprise* (offre) · *rappel* ·
*rencontre* · *source* (un job board relu chaque nuit — plus « board », « firme », « site » pour dire la même chose) ·
*noter / notation / notée* (plus « scoring », « scorée ») · *l'IA* (plus « LLM » à l'écran). Les noms de scripts
(`apply_plan.py`, `apply_runner.py`) et le vocabulaire système (« schéma », « Supabase », « dry-run ») ne s'affichent pas.
Icônes : SVG monoligne 1.7 (jamais de flèche / coche / chevron en texte). Points médians : un séparateur de liste, pas un tic.

## 6. Ce qui reste volontairement différent

| | App | Landing | Pourquoi |
|---|---|---|---|
| Fond | `bg-app` oklch 15 % | scène #07080c | le poster et les halos sont étalonnés dessus (labo, décision 7) |
| Accent des CTA | périwinkle | sable | matière de l'emblème (labo, décision 3) |
| Hauteur des contrôles | 32 px | 44 px (nav, CTA, champ 54) | registre brand : cibles généreuses, une seule action par écran |
| Mouvement | CSS 120-220 ms | GSAP entrée + révélations (une fois), parallaxe de la stèle | brand : une chorégraphie de premier chargement qui gagne sa place |
| Contenu max | 1120 → 1500 px | 1280 px | gouttières fluides `clamp` côté landing |
