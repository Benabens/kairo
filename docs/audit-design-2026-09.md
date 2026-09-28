# Audit design & « AI slop » — Kairo, septembre 2026

Passe d'audit du 25/09/2026 (brief `docs/prompts/PROMPT-AUDIT-AI-SLOP.md`), menée avec le skill **impeccable** (`critique` + `audit`,
registre **product**), recoupée avec **styleseed-design-review** (rubrique 74 règles), les anti-patterns de
**ui-ux-pro-max**, et comparée aux design systems de référence **Linear** et **Raycast** (`~/.claude/design-systems/`).
Cinq surfaces auditées : Aujourd'hui, Inbox + fiche, Pipeline, Réglages, `/login`, plus ⌘K.

Captures : `docs/audit-2026-09/before/` (état du commit `c4b2cd9`), `docs/audit-2026-09/after/` (après corrections objectives, #37)
et `docs/audit-2026-09/after-decisions/` (après les décisions de Ben sur les propositions § 5, #38 — voir § 8),
en 1440 × 900 et 390 × 844, Chrome headless (Playwright, `deviceScaleFactor` 1, mobile avec émulation tactile).

---

## 1. Verdict AI slop — franc

**Non, Kairo ne « sent pas l'IA ».** Le test du registre product (*un utilisateur de Linear / Raycast / Stripe s'assiérait-il
devant cette interface en confiance ?*) est passé : rangées denses et non cartes, un seul accent, hairlines 1 px, mono pour
les données, aucun gradient décoratif, aucune carte-vitrine, aucun hero-metric, aucune grille de cartes identiques, aucune
police display, copie en français naturel avec une voix (« l'horizon est dégagé », « passés sous l'horizon »).
Le détecteur déterministe d'impeccable, validé sur un fichier témoin volontairement « slop » (3 tells trouvés), remonte
**0 anti-pattern** sur `app/src`.

Ce qui reste comme *tells* — tous des choix validés par Ben dans la maquette V3, donc traités en **propositions** (§ 5) :

1. **Les eyebrows en capitales espacées comme grammaire de section** (8 emplois : sidebar « GÉNÉRAL » pour un seul lien,
   « POURQUOI CE SCORE », DESCRIPTION / ACTIVITÉ / NOTES, PROFIL DE SCORING / HISTORIQUE, NAVIGATION / ACTIONS dans ⌘K).
   C'est le réflexe le plus saturé des générations 2023-2026 ; Linear titre ses groupes en casse normale.
2. **La barre latérale colorée de 3 px sur les cartes kanban** (modèle Huntr) : ban absolu d'impeccable (« side-stripe »),
   et le seul endroit où le détecteur navigateur *aurait* sonné si la barre était un `border-left` plutôt qu'un pseudo-élément.
3. **Trois boutons « Scanner » sur le même écran** (widget sidebar, topbar, ligne de pied d'Aujourd'hui) et **quatre mots
   pour un même objet** (signal / offre / opportunité / annonce) : ce n'est pas de l'esthétique IA, c'est de l'IA qui
   empile des passes sans relire l'ensemble.
4. **Listes intégralement colorées** (67 chips bleus, 52 chips rouges dans Réglages ; « Rolling · continu » sur ~90 % des
   rangées Inbox) : la couleur ou l'étiquette qui ne discrimine plus rien.

Test du réflexe de catégorie : « CRM de carrière pour un dev qui vit dans Linear » → dark, indigo, Inter, mono. Oui, on
devine la palette depuis le brief — mais c'est la **direction explicite** de Ben (note « UX — direction & références »),
pas un défaut. Ce qui appartient à Kairo : la stèle-comète, la métaphore de l'horizon (glyphe + copie), les pills de score
et les paliers. Le second-ordre (« Linear-like mais pas un clone ») n'est pas un problème à corriger, c'est une identité à
faire grandir — hors périmètre de cet audit.

---

## 2. Scores

### 2.1 Heuristiques de Nielsen (impeccable `critique`, 0-4)

| # | Heuristique | Score | Constat |
|---|---|---|---|
| 1 | Visibilité de l'état du système | 3 | Squelette au bootstrap, point « Scraper » qui pulse, toasts avec Annuler, compteurs partout. Manque : aucune confirmation visible de la sauvegarde des Réglages (« Enregistré automatiquement » est une promesse muette). |
| 2 | Adéquation au monde réel | 3 | Français naturel, dates relatives. Mais quatre termes pour un objet (§ 5 S2) et un UUID de 36 caractères en tête de fiche (corrigé). |
| 3 | Contrôle et liberté | 4 | Annuler sur chaque action destructive, Échap partout avec retour du focus, « Tout remettre », shell `inert` sous le modal. |
| 4 | Cohérence et standards | 3 | Deux valeurs de survol de rangée (42 % / 55 %), bouton « Relancer » réimplémenté hors `.btn`, flèche / coche / emoji en texte à côté de SVG, 6 épaisseurs de trait d'icônes. Partiellement corrigé. |
| 5 | Prévention des erreurs | 3 | Ajout manuel validé, filtres explicites, aucune suppression sans Annuler. |
| 6 | Reconnaissance plutôt que rappel | 3 | Raccourcis affichés sur les boutons et dans « ? ». Sidebar repliée sans nom accessible (corrigé). |
| 7 | Flexibilité et efficacité | 4 | j/k/s/e/o/↵/?, ⌘K global, [ ] au kanban, tri et regroupement persistés. |
| 8 | Esthétique et minimalisme | 3 | Trois « Scanner », « Rolling · continu » répété, cinq « + Ajouter » pointillés, UUID brut. |
| 9 | Récupération d'erreurs | 3 | Messages clairs (« Lien invalide ou expiré — redemande un lien »), Réessayer, page d'erreur sobre. |
| 10 | Aide et documentation | 2 | « ? » sur l'Inbox seulement ; le Pipeline n'a qu'un hint, Aujourd'hui et Réglages rien. |
| | **Total** | **31 / 40** | **Good** — base solide, points faibles ciblés. |

Charge cognitive (checklist impeccable) : 2 échecs sur 8 — *chunking* (barre d'outils Inbox : 7 paliers + 6 filtres + « ? »
avant la première rangée) et *minimal choices* (Aujourd'hui : 3 façons de lancer un scan). Modérée, à traiter.

### 2.2 Audit technique (impeccable `audit`, 0-4) — avant → après

| # | Dimension | Avant | Après | Constat clé |
|---|---|---|---|---|
| 1 | Accessibilité | 2 | 3 | 9 contrastes < 4.5:1 mesurés sur le rendu, focus des champs à 2.9:1, liens de la sidebar repliée sans nom, 4 champs sans label, menus sans rôle ni clavier. Tout corrigé ; reste la sémantique des rangées cliquables (`div`/`article` focalisables sans rôle). |
| 2 | Performance | 3 | 3 | Flou 16 px permanent sur la topbar (rien ne défile dessous), flou sur les actions flottantes, `backdrop-filter` animé sur le voile : retirés. Fenêtrage à 120 lignes et squelette déjà en place. |
| 3 | Responsive | 2 | 3 | À 390 px : topbar 440 px pour 328, sidebar 103 px pour 61, UUID sur 4 lignes, en-tête Pipeline en 3 colonnes ; à 1440 px : 5ᵉ colonne du kanban hors écran (1378 px pour 1190). Cibles tactiles 16-32 px. Tout corrigé. |
| 4 | Thème | 3 | 4 | Tokens OKLCH complets, mais 4 valeurs Tailwind arbitraires (toast), 3 couleurs en dur, 2 z-index en dur, 7 styles inline, 9 classes mortes. Corrigé. |
| 5 | **Anti-patterns (critique)** | 3 | 3 | Aucun slop ; tells restants = choix validés (§ 5). |
| | **Total** | **13 / 20** | **16 / 20** | Acceptable → **Good**. |

### 2.3 StyleSeed (rubrique 74 règles, /100) — avant → après

| Catégorie | Avant | Après | Déductions restantes |
|---|---|---|---|
| Cohérence (20) | 15 | 17 | traits d'icônes 1.7 / 2 / 2.4 / 2.6 (−3) |
| Discipline de couleur (16) | 10 | 14 | chips de Réglages tous colorés (−2) |
| Hiérarchie & typo (16) | 14 | 15 | 12 tailles pour une échelle documentée à 11 (−1) |
| Layout & espacement (12) | 11 | 11 | « + Ajouter » répété ×5 (−1) |
| États (12) | 10 | 11 | pas d'état `aria-invalid` sur les champs (−1) |
| UX writing (12) | 9 | 10 | signal / offre / opportunité / annonce (−2) |
| Motion & finition (12) | 11 | 12 | — |
| **Total** | **80 (B)** | **90 (A)** | |

---

## 3. Preuves (Assessment B — déterministe + navigateur)

- **Détecteur CLI impeccable** (`detect.mjs --json app/src`, mode regex TSX/CSS, avec et sans `--gpt`, avec et sans DESIGN.md) :
  **0 finding**. Validé au préalable sur `slop-test/` (side-tab ×2, gradient-text ×1 trouvés).
- **Détecteur navigateur impeccable** (`detect-antipatterns-browser.js` injecté par Playwright dans les 5 écrans + fiche,
  1440 px) : 64 findings bruts, **~58 faux positifs** : `tiny-text` sur les nœuds `<style>`/`<script>` de `<head>`,
  `low-contrast` calculé sur un fond `#ffffff` supposé (le fond réel est `#0a0b0e` : le même texte mesure 5.8:1),
  `overused-font` Inter (permission explicite du registre product), `gradient-text` / `layout-transition` /
  `theater-slop-phrase` attribués à `<body>` mais venant de l'overlay dev de Next (`nextjs-portal`) — le CSS servi ne contient
  ni `background-clip: text` ni `transition: height`. **Vrais** : `gpt-thin-border-wide-shadow` sur le modal (1 px + 70 px de
  flou — conservé comme élévation, cf. § 5 S8), `line-length` ~91 caractères sur l'intro des Réglages (corrigé : 60 ch),
  `clipped-overflow-container` sur `.main` (risque théorique pour les menus, non observé).
- **Mesures propres** (script Playwright `evidence.mjs`, contraste calculé sur le fond composité réel, couleurs résolues par
  canvas) : voir les chiffres avant / après dans le § 4. Overlay `[Human]` dans le Chrome de Ben : non tenté (onglet piloté
  par l'extension = masqué, hydratation gelée — piège machine connu) ; l'injection headless en tient lieu.

---

## 4. Problèmes OBJECTIFS — tous corrigés (commit #37)

Mesurable, sans débat de goût. « Avant » = mesuré sur `c4b2cd9`, « après » = mesuré après correction, même protocole.

### 4.1 Contraste (WCAG 1.4.3 / 1.4.11)

| Élément | Avant | Après | Correction |
|---|---|---|---|
| Widget « Scraper » : « Dernier scan … » (`ink-4` sur `bg-card`) | 4.27 | ≥ 5.0 | `ink-3`, mono en `ink-2` |
| Méta de la rangée **sélectionnée** de l'Inbox (`ink-4` sur `accent-soft`) | **3.71** | ≥ 9 | `.feed-row.sel .f-meta` → `ink-2` |
| Lieu sur carte kanban (`ink-4` sur `bg-card`) | 4.27 | ≥ 5.0 | `ink-3` |
| Placeholder ⌘K (`ink-4` sur `bg-raised`) | **3.88** | 4.66 | `ink-3` |
| En-têtes de groupe ⌘K, titre du menu « ? », icônes ⌘K (`bg-raised`) | 3.88 | ≥ 4.6 | `ink-3` |
| Placeholder des Notes, aide du formulaire d'ajout, méta du bloc réseau (`bg-card`) | 4.28 | ≥ 5.0 | `ink-3` |
| Placeholder du champ email (défaut navigateur) | 4.61 | 5.14 | `ink-3` explicite |
| **Token `--ink-3`** : 63 % → **64.5 %** pour tenir 4.5:1 jusque sur `bg-raised` (4.37 → 4.64). | | | |
| Focus des champs : bordure `accent-line` seule | **2.9:1** | ring global 2 px (≥ 4.2) | `outline: none` retiré sur `.field-in` / `.notes` |

Règle écrite dans `DESIGN.md` : `ink-4` seulement sur app / side / panel ; `ink-3` minimum sur card / raised ; `ink-2` sur une rangée sélectionnée.
Non corrigé, assumé : les séparateurs « · » et « / » en `--line-strong` (1.3-1.75:1) sont décoratifs ; les initiales des tuiles (8-10 px) sont `aria-hidden`.

### 4.2 Échelle typographique

`DESIGN.md` promettait une échelle 11-20 px ; le CSS utilisait **15 tailles de 8 à 26 px**, dont 10 / 10.5 px pour du texte
porteur d'information sous 1440 px : badges d'effet des Réglages (10 px), « Pourquoi ce score », touches `kbd`, compteurs de
colonnes, « 63 j sans action », dates mono, « provisoire » (9.5 px). → **Plancher 11 px** sur tout texte informatif
(18 déclarations passées à `1.1rem`). Mesuré après : 0 texte informatif < 11 px à 390 comme à 1440.
Intro des Réglages ~91 caractères par ligne → 60 ch.

### 4.3 Responsive & débordements (mesurés)

| Écran | Avant | Après |
|---|---|---|
| Topbar à 390 px | `scrollWidth` 440 px pour 328 px : recherche réduite à 16 px, bouton Scanner hors écran | 0 débordement ; sélecteur d'espace en icônes (`aria-label` + `title`), recherche 40 px |
| Sidebar repliée (≤ 920 px) | 103 px pour 61 px : « Scraper » et le bouton de déconnexion sortaient du rail | rail 50 px utiles, widget empilé, avatar / déconnexion en colonne |
| Kanban à 1440 px | `scrollWidth` 1378 px pour 1190 : **la colonne « Offre » est coupée** | 1190 / 1190 : 5 colonnes visibles (`minmax(210px)`, `min-width` 1090) ; badge « 63 j » compact sous 200 px de carte (container query) |
| Carte kanban | société rognée en « Ju… » au profit du lieu | la société prime (`max-width` 60 %), le lieu se rogne |
| En-tête de fiche à 390 px | UUID de 36 caractères sur 4 lignes | référence courte 8 hex (UUID en `title`), fil d'Ariane avec ellipse |
| En-tête Pipeline à 390 px | h1 + note + hint en 3 colonnes de 5 lignes | enroulé ; hint « glisse les cartes » masqué sur tactile / étroit |
| Actions flottantes de l'Inbox ≤ 860 px | recouvraient le titre de la rangée sélectionnée | masquées (la fiche porte les mêmes actions, s / e au clavier) |
| Cibles tactiles (émulation `pointer: coarse`, 390 px) | 16 familles < 44 px (chips 30, filtres 30, boutons 27, liens 32, bouton scan 16 × 24) | ≥ 44 px pour boutons, filtres, chips, liens de navigation, en-têtes de groupe, champs ; 40 px pour les petits boutons (`.btn-sm`, sélecteur d'espace, bouton du rail) ; les liens de titre inline restent exemptés (WCAG 2.5.8) ; **rendu souris inchangé** |

### 4.4 Accessibilité (hors contraste)

- Liens de la sidebar repliée : libellés en `display: none` → **aucun nom accessible** ≤ 920 px. → `.sr-only`.
- 4 champs du formulaire d'ajout de carte : placeholder seul → `aria-label`.
- Menus de filtre : `aria-haspopup="menu"` sans `role="menu"` / `menuitemradio`, ni ↑/↓, ni Échap → implémentés, focus rendu au bouton.
- Messages de connexion sans `aria-live` → `role="alert"` / `role="status"`.
- `<time>` sans `datetime` (×3) → `dateTime` ; « maintenant » n'est plus un `<time>`.
- Pipeline sans landmark `<main>` (les 3 autres pages en ont un) → `<main>`.

### 4.5 Thème, tokens, cohérence de code

- Toast : 4 valeurs Tailwind arbitraires (`rounded-[10px] px-[15px] text-[12.5px] shadow-[…]`) → classes `.toast*` à tokens.
- Couleurs en dur : voile du modal / ⌘K, 2ᵉ arrêt de l'avatar, pouce de scrollbar → `--scrim`, `--accent-solid-2`, `--line-hover`.
- z-index en dur : carte en drag (`40` inline), en-tête collant (`2`) → `--z-drag`, `--z-sticky`.
- 7 styles inline → classes (`.btn-block`, `.f-body`, `.m-props`, `.m-score .unit`, `.ag-row-act`, `.ag-row-sm`, `.arch-row .st-label`, `.taglist:not(:empty)`).
- 9 classes CSS mortes supprimées (`.chip`, `.panel-head/-title/-note/-count`, `.row-main/-title/-meta`, `.brand .sub`, `.cmdk-group`).
- Deux glyphes « horloge » différents pour la même idée → un seul, deux tailles.
- Survol de rangée : 42 % (Aujourd'hui) vs 55 % (Inbox, archivés) → token `--hover` unique.
- Flèche « → », coche « ✓ » et emoji « 🎉 » en texte dans des boutons / toasts, à côté d'icônes SVG → SVG monoligne, plus d'emoji.

### 4.6 Performance & motion

- Topbar : `backdrop-filter: blur(16px)` permanent alors que **rien ne défile dessous** (le scroll vit dans `.scroll`, sous la topbar) → fond opaque, pixel identique.
- Actions flottantes : flou 8 px sur un fond déjà opaque → retiré.
- Voile du modal : `backdrop-filter` **animé** (0 → 7 px en 180 ms, plein écran) → posé d'un coup, seule l'opacité fondu.
- Survol des cartes kanban : `1px border + 0 8px 24px` (tell « ghost-card », et contraire à l'interdit maison « ombres > 8 px en décoration ») → élévation par palier de surface (`bg-raised` + `line-strong`), comme Linear.
- `prefers-reduced-motion` : déjà global et correct (vérifié).

### 4.7 Documentation dérivée

- `DESIGN.md` décrivait un autre système (tokens `--bg-content/--bg-surface`, accent 277, drawer droit de 480 px, palette de
  score fausse « 90+ violet · 75-89 vert », toasts bas-droite). → régénéré depuis le code (impeccable `document`), avec les règles de contraste et le plancher typographique.
- `PRODUCT.md` : « M2 Computer Science à Paris » → bachelor EPFL, aligné sur le profil corrigé le 17/09 (#30).

---

## 5. Choix SUBJECTIFS — propositions tranchées par Ben (décisions et application : § 8)

Classées par impact. Illustrations : captures `before/`.

**S1 — Un seul « Scanner » par écran.** Aujourd'hui en a trois (widget sidebar, bouton topbar, ligne de pied) + ⌘K.
Proposition : garder le bouton de la topbar (statut + dernier scan) et ⌘K ; le widget sidebar devient une simple ligne
« Dernier scan 25 sept. » sans bouton, et la ligne de pied d'Aujourd'hui disparaît. Un écran, une commande.
*(`aujourdhui-1440.png` : trois affordances pour une action.)*

**S2 — Un glossaire, puis un seul mot par écran.** Aujourd'hui : « signaux » ; Inbox : « signaux pertinents » / « signal ignoré » ;
⌘K : « Opportunités » ; fiche : « Détail de l'opportunité » ; Réglages : « Exclut des offres » ; pied de page : « opportunités » ;
bouton : « Annonce ». Proposition : **signal** = ce qui n'est pas encore trié (Inbox, Aujourd'hui), **offre** = l'objet en
général (Réglages, compteurs, ⌘K), **annonce** = la page d'origine (bouton, lien de titre), **candidature** = une carte du
pipeline ; « opportunité » ne reste que dans le code.

**S3 — Sortir des eyebrows en capitales.** Linear et Raycast titrent leurs groupes en casse normale (12-13 px, 500, ink-subtle,
tracking 0 à +0.4 px). Proposition : titres de section de la fiche (Description / Activité / Notes) et des Réglages en
13 px / 600 / `ink-2`, casse normale ; supprimer « Général » dans la sidebar (une section pour un lien) ; garder une seule
famille d'étiquettes capitales pour les *badges* (effet d'un réglage, « provisoire », « poste principal »), pas pour les titres.

**S4 — Kanban : colonnes plates et plus de barre latérale.** La barre colorée 3 px à gauche des cartes est le tell n°1 des
détecteurs ; les cinq colonnes sont cinq panneaux bordés, chacun avec un « + Ajouter » pointillé et un « Aucune carte ».
Proposition Linear : colonnes sans cadre (en-tête point + libellé + compteur, un « + » 24 px dans l'en-tête), cartes sans barre
(la couleur de statut vit dans le point d'en-tête et, sur la fiche, dans la propriété Statut), colonne vide = rien.
*(`pipeline-1440.png`.)*

**S5 — « Rolling · continu » n'est pas une information.** Il apparaît sur ~90 % des rangées de l'Inbox. Proposition : la
colonne échéance ne montre que les vraies dates (candidature, début d'événement) et reste vide sinon ; « Rolling » reste
dans la fiche.

**S6 — Chips neutres dans les Réglages.** 67 chips bleus et 52 rouges : la couleur répète le libellé du champ. Proposition :
chips `bg-card` + `line`, le badge d'effet (déjà coloré) porte seul la sémantique ; le rouge revient au survol du « × » de
suppression.

**S7 — Jauge sous le score de la fiche.** Le « 94 / 100 » en 26 px mono coloré suffit ; la barre en dessous est un
hero-metric miniature (chiffre + jauge + étiquette). Proposition : retirer la jauge, ou la garder seulement pour un score provisoire (bord pointillé → barre hachurée).

**S8 — Ombres des surfaces flottantes.** Modal `0 24px 70px`, menus et toasts `0 8px 24px` sur un voile déjà flouté.
Linear « résiste presque totalement aux ombres sur dark », Raycast n'en a aucune. Proposition : modal `0 12px 32px / 0.4`,
menus `0 4px 12px`, en gardant la bordure `line-strong`.

**S9 — Pied de sidebar.** « Benjamin A. · Bachelor EPFL · SC » et l'avatar « BA » sont en dur dans `sidebar.tsx`, avec le
dernier dégradé de l'app. Proposition : nom et sous-titre lus depuis la table `profile` (ou l'email de session), avatar plat
`accent-solid`.

**S10 — L'échéance qui disparaît au survol.** Survoler une rangée cache la date pour laisser la place aux actions
(`visibility: hidden`). Proposition : actions à gauche de la date (la rangée a la place à ≥ 1100 px), ou date conservée en
`ink-4` derrière le groupe d'actions.

**S11 — Chips de paliers : cinq couleurs en ligne.** Vert · bleu · ambre · ambre · rouge côte à côte lisent « arc-en-ciel ».
Les couleurs *sont* l'information (palier de score), mais le point coloré pourrait n'apparaître que sur les paliers actifs,
les inactifs en gris.

**S12 — Scrollbars.** `::-webkit-scrollbar` force les barres classiques sur macOS et n'existe pas sur Firefox. Le standard
`scrollbar-width: thin; scrollbar-color: var(--line-strong) transparent` donne le même rendu fin. (Remplacer, ne pas cumuler : Chrome ignore `::-webkit-scrollbar` dès que `scrollbar-color` est posé.)

**S13 — Stagger à chaque montage.** Changer d'espace ré-anime toute la liste (fade + 4 px, 8 × 26 ms). Proposition : animer au
premier montage et à l'arrivée de nouvelles lignes seulement.

**S14 — Aide contextuelle.** Le « ? » n'existe que sur l'Inbox. Proposition : le même menu dans la topbar (global), avec les
raccourcis de l'écran courant ([ ] sur Pipeline, ↵ / Échap partout).

---

## 6. Comparaison Linear / Raycast (ce que Kairo fait pareil, et pas)

| Axe | Linear | Raycast | Kairo |
|---|---|---|---|
| Fond | #010102 → surface-1 #0f1011, échelle de 4 surfaces | #07080a → #0d0d0d → #101111 → #121212 | oklch 15 → 17 → 20 → 23 → 26.5 %, cinq surfaces ✓ (moins noir, assumé : « jamais #000 ») |
| Accent | lavande #5e6ad2, ≤ brand mark + CTA + focus | blanc (CTA), accents saturés réservés aux illustrations | périwinkle 274, ≤ 10 % ✓ ; les paliers de score ajoutent 4 teintes (information) |
| Bordures | hairline #23252a, jamais d'ombre sur dark | hairline #242728, **aucune ombre** | hairlines ✓ ; ombres 24-70 px sur modal / menus / toast (S8) |
| Rayons | 8 boutons · 12 cartes · 16 panneaux | 6 · 8 · 10 · 16 | 8 · 10 · 14 ✓ |
| Typo | Inter-like 500-600, eyebrow 13 px +0.4 px **casse normale** | Inter ss03, captions 12-13 px tracking +0.1/+0.4 | Inter cv05/ss01, eyebrows 11 px capitales +0.06 em (S3) |
| Élévation au survol | palier de surface + hairline-strong | palier de surface | ✓ depuis cet audit (cartes kanban) |
| Focus | ring 2 px primary à 50 % | — | ring 2 px accent à 75 % ✓, désormais aussi sur les champs |

---

## 7. Notes d'exécution

- Cible : `app/src` (slug impeccable `app-src`), pas de `.impeccable/critique/ignore.md`.
- Indépendance des assessments : dégradée (session mono-agent) — A (revue design sur code + captures) terminé avant lecture de B.
- Détecteur CLI : 0 finding (mode fichiers) ; mode URL indisponible (puppeteer absent) → script navigateur injecté par Playwright.
- Serveur dev local `next dev` sur 3005 (`DEV_SKIP_AUTH`, données réelles, lecture seule), arrêté avant le build ; aucun appel LLM ; aucune écriture en base.
- Fichiers temporaires : scratchpad de session uniquement (`evidence.mjs`, `inject.mjs`, `contrast.mjs`, `slop-test/`).
- Vérifications finales : `tsc` ✓, `eslint` ✓, `next build` ✓, mesures « après » ✓ (0 contraste informatif < 4.5:1, 0 texte informatif < 11 px, 0 débordement, 0 focus manquant).

---

## 8. Après application des décisions de Ben (#38, 25/09)

Ben a tranché les propositions du § 5 : **S1, S2, S3, S5 à S14 appliquées**, **S4 refusée** (la barre colorée de 3 px des cartes
kanban, élément Huntr qu'il a choisi, reste — les colonnes, « + Ajouter » et les états vides n'ont pas été retouchés non plus).
Commandes impeccable mobilisées : `distill` (S1, S5, S7), `clarify` (S2), `typeset` (S3), `quieter` (S6, S8, S11), `polish` (S9, S10,
S12, S13), `harden` (S14) ; rubriques StyleSeed, ui-ux-pro-max et web-design-guidelines rejouées ; design systems Linear / Raycast
pour les titres de section et les ombres. Rien n'est sorti du design validé ni des tokens existants.

### 8.1 Ce qui a été appliqué

| # | Appliqué | Où |
|---|---|---|
| S1 | **Un seul « Scanner » par écran** : bouton de la topbar (statut + dernier scan) et ⌘K. Le widget de la sidebar devient une ligne « Dernier scan · aujourd'hui » (`.scan-last`, sans bouton, `aria-live`) ; la ligne de pied d'Aujourd'hui est supprimée. | `sidebar.tsx`, `today.tsx`, `globals.css` |
| S2 | **Glossaire** appliqué partout : *signal* = pas encore trié (Inbox, Aujourd'hui, toasts, raccourcis), *offre* = l'objet (⌘K « Offres », « Fiche de l'offre », « Notes sur l'offre », Réglages, toast démo, 404, description du manifeste), *annonce* = la page d'origine, *candidature* = carte du Pipeline (« Ajouter une candidature dans… », « Aucune candidature », « Candidature marquée acceptée »). « opportunité » ne subsiste que dans le code. | 12 fichiers, dont `command-menu.tsx`, `detail-modal.tsx`, `board.tsx`, `layout.tsx`, `manifest.ts`, `not-found.tsx`, `store.tsx` |
| S3 | **Plus d'eyebrow en capitales** : titres de section de la fiche (Description / Activité / Notes / Ton réseau ici) et des Réglages en 13 px / 600 / `ink-2` casse normale ; groupes de ⌘K et de l'aide en 11.5 px / 500 / `ink-3` ; étiquette « Pourquoi ce score » en casse normale ; code des pages de statut sans tracking ; « Général » supprimé de la sidebar (Réglages = un lien, séparé par l'espace). Les capitales espacées restent aux **badges** (effet d'un réglage, « poste principal »). | `globals.css`, `sidebar.tsx` |
| S5 | **« Rolling · continu » disparaît des rangées** : la colonne échéance ne montre que les vraies dates (candidature, début / en cours d'événement), vide sinon ; « Rolling » reste dans la propriété Échéance de la fiche. | `inbox-feed.tsx` |
| S6 | **Chips neutres dans les Réglages** (`bg-card` + `line`, `ink-2`) : le badge d'effet porte seul la couleur ; le « × » d'un mot-clé exclu rougit au survol. | `globals.css` |
| S7 | **Jauge retirée** sous le score de la fiche ; un hairline sépare le score des propriétés. | `detail-modal.tsx`, `globals.css` |
| S8 | **Ombres courtes** : `--sh-3` 0 24/70 → 0 12/32 px (0.40), `--sh-2` 0 8/24 → 0 4/12 px (0.32) ; bordure `line-strong` conservée. | `globals.css` |
| S9 | **Pied de sidebar lu depuis les données** : intitulé court du profil (table `profile`, `profileTagline`) + email de session (claims JWT, `getClaims`, aucun aller-retour réseau ; `ALLOWED_EMAIL` en bypass dev ; fixture en mode démo), initiales dérivées, avatar plat `--accent-solid` (dernier dégradé supprimé, token `--accent-solid-2` retiré). | `lib/user.ts`, `data-server.ts`, `data.ts`, `store.tsx`, `sidebar.tsx` |
| S10 | **L'échéance ne disparaît plus au survol** ≥ 1100 px : colonne échéance fixe (104 px), les actions se posent à sa gauche (`:has(.f-due)`) ; sous 1100 px, comportement précédent. | `globals.css` |
| S11 | **Chips de paliers** : point gris au repos, coloré au palier seulement coché ou survolé. | `globals.css` |
| S12 | **Scrollbars standard** : `scrollbar-width: thin; scrollbar-color: var(--line-strong) transparent` sur `html`, plus aucun `::-webkit-scrollbar` (token `--line-hover` retiré). | `globals.css` |
| S13 | **Stagger au premier montage seulement** : `useEntrance()` (700 ms) — changer d'espace, filtrer, « Afficher plus » ou déplacer une carte ne ré-anime plus la liste ; vrai côté serveur, zéro mismatch. | `atoms.tsx`, `inbox-feed.tsx`, `today.tsx`, `board.tsx` |
| S14 | **Aide « ? » globale** dans la topbar : raccourcis de l'écran courant (Aujourd'hui, Inbox j/k/s/e/o, Pipeline [ ], Réglages) puis ceux valables partout ; touche ? hors saisie et fiche fermée ; `role="dialog"`, Échap rend le focus au bouton ; masquée ≤ 640 px (pas de clavier, et la barre tient en 328 px). Le « ? » de l'Inbox et son gestionnaire local sont supprimés. | `shell/help-menu.tsx`, `topbar.tsx`, `inbox-feed.tsx` |

### 8.2 Re-mesure (rendu réel, `after-decisions/measures.json`, 7 surfaces × 2 viewports)

| Mesure | Résultat |
|---|---|
| Contraste texte informatif < 4.5:1 (fond composité, opacité cumulée) | **0** sur 14 rendus |
| Texte informatif < 11 px | **0** |
| Débordement horizontal (`html`, `.main`) | **0** (le « ? » ajouté débordait de 6 px à 390 : masqué ≤ 640 px) |
| Cibles tactiles < 24 px à 390 px (émulation tactile, liens inline exemptés) | **0** |
| Focus visible sur 30 tabulations (Aujourd'hui, Inbox, Pipeline, Réglages, login) | **0 manquant** |
| Erreurs console | **0** |
| Eyebrows en capitales hors badges | **0** (8 avant) |
| Boutons « Scanner » par écran | **1** (3 avant) |
| Rangées Inbox « Rolling » | **0** (~90 % avant) |
| Chips colorés dans Réglages | **0** (119 avant) |
| Ombres > 32 px de flou | **0** (modal 70 px avant) |
| Jauge de score, `::-webkit-scrollbar` | **0** |
| Détecteur déterministe impeccable (`detect.mjs app/src`) | **0 finding** |
| Vérifié à la main (Playwright) | survol d'une rangée à échéance : actions à gauche, date visible, aucun chevauchement ; aide ouverte par ?, fermée par Échap avec focus rendu ; pied de sidebar « Étudiant en bachelor à l'EPFL · abensur.benjamin@… », avatar « AB » ; points de paliers gris sauf le palier coché |

Captures : `docs/audit-2026-09/after-decisions/{aujourdhui,inbox,fiche,pipeline,reglages,login,cmdk}-{1440,390}.png`, plus
`inbox-hover-1440.png` (S10) et `aide-1440.png` (S14).

### 8.3 Scores après décisions

**Nielsen (impeccable `critique`)** : 31 → **35 / 40**. H2 Adéquation au monde réel 3 → 4 (un mot par objet, plus d'UUID) ;
H4 Cohérence 3 → 4 (une seule commande Scanner, une seule aide, une seule grammaire de titres) ; H8 Esthétique et minimalisme
3 → 4 (plus de « Rolling » répété, de triple Scanner, de jauge ni de chips colorés) ; H10 Aide et documentation 2 → 3 (aide sur
tous les écrans, contextuelle ; il manque encore une documentation au-delà des raccourcis). Charge cognitive : 1 échec sur 8
(*chunking* de la barre d'outils Inbox, inchangé) — *minimal choices* résolu.

**Audit technique (impeccable `audit`)** : 16 → **17 / 20** (Good). Anti-patterns 3 → 4 : plus d'eyebrows, ombres courtes, chips
neutres, scrollbars standard ; la barre latérale du kanban reste le seul *tell* du détecteur, **assumé par Ben** (S4 refusée).
Accessibilité 3, performance 3, responsive 3, thème 4 inchangés (rangées cliquables toujours sans rôle explicite).

**StyleSeed (74 règles)** : 90 → **95 / 100 (A)**. Cohérence 17 → 18 (une grammaire de titres ; −2 : traits d'icônes 1.7 / 2 / 2.4 / 2.6),
Discipline de couleur 14 → 16 (chips neutres, points de paliers gris), UX writing 10 → 12 (glossaire), Hiérarchie 15 (12 tailles),
Layout 11 (« + Ajouter » ×5, conservé avec S4), États 11 (`aria-invalid` absent), Motion 12.

Ce qui n'est **pas** fait, à dessein : S4 (barre colorée des cartes, décision de Ben), le rôle ARIA des rangées cliquables (hors des
propositions), l'`aria-invalid` des champs, l'unification des épaisseurs de trait des icônes.
