# Design

Système visuel du Career CRM (`app/`), tel qu'il est **réellement codé** dans `app/src/app/globals.css`
(porté de la maquette validée `mockups/claude-v3/tokens.css`). Ce fichier documente l'intention ; le CSS fait foi.
Références : `design-refs/linear-issue-detail-dark.png` (vibe), `design-refs/huntr-kanban-wishlist-applied.png`
(modèle fonctionnel du kanban, transposé dark).
**Tokens : `app/src/styles/tokens.css` (source unique, partagée avec la landing — `docs/DESIGN-SYSTEM.md`).** Passe UX n°2 du 28/09
(`docs/audit-ux-2026-09-v2.md`) : sélecteur d'espace = **GlassMenu**, le menu « verre dépoli » (`shell/glass-menu.tsx`, seule exception au
« pas de glass », touches 1/2/3, dock bas-centré ≤ 640 px) ; glossaire étendu (*source*, *noter / notation*, *l'IA*, *entreprise*). Dernière mise à jour : audit design 09/2026 (`docs/audit-design-2026-09.md`), décisions de Ben sur ses propositions (#38) et espace Réseau (28/09, `docs/RESEAU.md`).

## Theme

**Refonte « Kravio » (branche `ux-refonte-kravio`, test du 17/10/2026 — `docs/refonte/RAPPORT.md`)** : deux thèmes.
Sombre par défaut (ci-dessous, inchangé) ; **clair** posé par `data-theme="light"` sur `<html>` (`lib/theme.ts`, choix
dans la carte du compte et Réglages › Apparence, clé localStorage `kairo-theme`, script inline sans flash). Le clair suit la
référence : page ≈ 98 %, sidebar ≈ 97 %, cartes blanches, bords ≈ 91 %, un seul accent = l'encre foncée (oklch 29 % 0.045 265),
textes ≥ 4,5:1 (ink-3 49 %, ink-4 52 %), couleurs de score et de statut assombries (`tokens.css` › `:root[data-theme="light"]`).
Rayon des cartes `--r-4` 14 → 12. Shell : sidebar à sections titrées (Navigation · Analyse · Support, petites capitales — écart
assumé, décision en labo), recherche ⌘K dans la sidebar, Pipeline déplié par étape, carte du compte ; topbar = fil d'Ariane +
menu verre + Scanner + cloche (actions du jour) + Réglages. Aujourd'hui = tableau de bord (`.dash*`, `.kpi*`, `.dcard`, `.seg`,
`.bars`, `.upd-*`, `.tbl`) : cartes blanches / panel, en-tête de tableau sur `--bg-inset`, segment actif en accent plein.

Dark (défaut). Gris-bleuté profond (teinte 264), jamais de noir pur. Cinq niveaux de fond :
`--bg-app` (fond de page et topbar) < `--bg-side` (sidebar) < `--bg-panel` (panneaux, colonnes, modal, chips) <
`--bg-card` (cartes kanban, inputs, widget scraper) < `--bg-raised` (menus, ⌘K, toasts, survol des cartes).
Les séparations se font par bordures 1 px (`--line`, `--line-soft`, `--line-strong`), pas par ombres.
Les ombres, courtes (`--sh-2` 4/12 px, `--sh-3` 12/32 px), ne servent qu'aux surfaces flottantes (menus, modal, ⌘K, toast) —
c'est la bordure `--line-strong` qui porte le bord —, jamais en décoration ni au survol. Scrollbars : le standard
(`scrollbar-width: thin`, pouce `--line-strong`), pas de `::-webkit-scrollbar`.

## Color

- **Fonds** : `--bg-app` oklch(15 % 0.007 264) · `--bg-side` 17 % · `--bg-panel` 20.2 % · `--bg-card` 23 % · `--bg-raised` 26.5 %.
- **Bordures** : `--line` 28 % · `--line-soft` 24 % · `--line-strong` 35 % (aussi pouce de scrollbar).
- **Texte** : `--ink` 95 % · `--ink-2` 78.5 % · `--ink-3` 64.5 % · `--ink-4` 60 %.
  **Règle de contraste (4.5:1 mesuré sur le rendu)** : `ink-4` ne se pose que sur `--bg-app`, `--bg-side`, `--bg-panel` ;
  sur `--bg-card` et `--bg-raised` le texte descend au plus à `ink-3` ; sur une rangée sélectionnée (`--accent-soft`), à `ink-2`.
  Les séparateurs « · » et « / » en `--line-strong` sont décoratifs (exemptés).
- **Accent** (actions primaires, sélection, focus, lien de titre au survol) : périwinkle `--accent` oklch(66 % 0.155 274),
  `--accent-bright` (texte accent), `--accent-solid` / `--accent-solid-h` (bouton primaire), `--accent-soft` (fond teinté 15 %),
  `--accent-line` (bordure teintée). Seule couleur de marque, ≤ 10 % de la surface.
- **Sémantique** : `--danger` (échéance ≤ 3 j, relance dépassée, mots-clés exclus) · `--warn` (échéance ≤ 7 j, > 7 j sans action) · `--ok`.
- **Score 0-100, couleur = palier, le chiffre est toujours donné** : `--score-hi` vert (≥ 90) · `--score-mid` bleu (75-89) ·
  `--score-low` ambre (55-74) · `--score-min` rouge (< 55). Un score de repli (heuristique) est **provisoire** : bord pointillé + tilde.
- **Statuts pipeline** : Wishlist violet · Candidaté bleu · Réponse ambre · Entretien turquoise · Offre vert · archivés `--ink-4`.
- **Tuiles logo** : initiales sur teinte dérivée du nom (`--th`), jamais d'image distante.
- **Logo Kairo** : lockup « maison v9 » (13/10/2026) — stèle inchangée + mot dessiné sans police ; composants `KairoLockup` / `KairoWordmark` / `KairoMark` (`components/shell/brand.tsx`), sidebar = stèle 32 → écart 8 → mot 23 centré (proportions du lockup : mot à 74 %). Construction, tailles minimales, couleurs, fichiers : `docs/brand/LOGO.md`. Jamais le mot tapé dans une police.
- **Groupes (Réseau)** : `--grp-cyan` · `--grp-green` · `--grp-amber` · `--grp-coral` · `--grp-violet` — les hues des statuts,
  tempérées (texte ≥ 4.5:1 sur panel). Seul usage : le point d'un groupe et la teinte des types de fait.
- **Tokens divers** : `--scrim` (voile du modal), `--hover` (survol de rangée, partout le même). Aucun dégradé décoratif : l'avatar est plat (`--accent-solid`), seules les tuiles d'initiales ont deux arrêts de la même teinte.

## Typography

Inter (UI, `cv05` + `ss01`) + JetBrains Mono (scores, dates, compteurs, raccourcis). `1rem = 10px` (`--fs-root` 62.5 %),
corps 13 px. **Échelle : 11 · 11.5 · 12 · 12.5 · 13 · 13.5 · 14 · 14.5 · 17 · 21 · 22 (h1) · 26 (score de la fiche).**
Plancher **11 px** pour tout texte porteur d'information (compteurs, dates, badges, raccourcis) ; seules les initiales
décoratives des tuiles (aria-hidden) descendent en dessous. Poids : 500 courant, 600 titres, 650 h1. Letter-spacing ≥ -0.02 em.
**Titres de section en casse normale** (Linear, Raycast) : 13 px / 600 / `ink-2` dans la fiche (Description / Activité / Notes /
Ton réseau ici) et les Réglages ; 11.5 px / 500 / `ink-3` pour les groupes de ⌘K ; l'étiquette du callout
« Pourquoi ce score » en 11.5 px / 600 accent. Les **capitales espacées sont réservées aux badges** (« provisoire », effet d'un
réglage « Exclut des offres », « poste principal »), jamais à un titre. La sidebar n'a pas de titre de section.
Sur grand écran, l'échelle monte d'un cran (`--fs-root` 67.5 % ≥ 1440 px, 70 % ≥ 1728 px) — c'est le seul point où la typo dépend du viewport.

## Layout

- Shell fixe : sidebar 234 px (250 ≥ 1440) + zone principale ; le scroll vit dans chaque page (`.scroll`), jamais sur `body`.
- Contenu centré `--content-max` 1120 px (1500 ≥ 1440, 1580 ≥ 1728), gouttières `--gutter`.
- Rayons : `--r-0` 4 · `--r-1` 6 · `--r-2` 8 (boutons, inputs, rangées) · `--r-3` 10 (cartes, notes) · `--r-4` 14 (panneaux, modal, ⌘K).
- Z-index sémantique : `--z-sticky` 2 · `--z-nav` 10 · `--z-dropdown` 30 · `--z-drag` 40 · `--z-overlay` 50 · `--z-modal` 60 · `--z-cmdk` 70 · `--z-toast` 80.
- Responsive structurel : ≤ 1080 recherche en icône ; ≤ 920 sidebar en rail d'icônes (libellés `.sr-only`, jamais `display:none`) ;
  ≤ 860 rangées Inbox sans échéance ni actions flottantes ; ≤ 720 fiche en une colonne (méta d'abord), Réglages en une colonne,
  en-tête Pipeline qui s'enroule ; ≤ 640 le sélecteur d'espace (GlassMenu) quitte la topbar et devient un dock fixe bas-centré
  (les pages réservent 92 px en bas). Le kanban ne défile jamais horizontalement : il se range selon la largeur de SA page
  (requête de conteneur, pas la fenêtre) — colonnes côte à côte dès 952 px (≥ 170 px chacune, repliables en étiquette de
  44 px), bandes empilées en dessous (une bande repliée = une ligne ; cartes en une colonne sous 560 px, en grille au-dessus).
- Écrans tactiles (`pointer: coarse`) : cibles ≥ 44 px (boutons, filtres, chips, liens de navigation), sans changer le rendu souris.

## Components

- **Feed row (Inbox)** : rangée dense (pas une carte) dans un `.panel`, `border-top` 1 px ; pill de score mono teintée au palier,
  tuile initiales, titre 13.5/600 = **vrai lien** vers l'annonce, raison LLM 12 `ink-2` sur une ligne, méta 11.5 `ink-4`
  (`ink-2` quand la rangée est sélectionnée), **échéance à droite seulement si une date est connue** (colonne fixe 104 px ;
  sans date : rien — « Rolling » ne se lit que dans la fiche). Sélection clavier = `--accent-soft` + barre accent 2 px (inset).
  Actions (Wishlist / Ignorer / Annonce) au survol ou à la sélection, ≥ 861 px seulement ; ≥ 1100 px elles se posent à gauche
  de l'échéance, qui reste lisible. **Barre de filtres (13/10, décision de Ben : « une ligne »)** : « Filtrer » (sections Score, Type, Source, Échéance, Et aussi) · « Affichage » (Tri, Grouper) · à droite « N affichés · N mis de côté » (lien vers la ligne sous la liste) ; les filtres actifs en **chips retirables** sous la barre + « Effacer les filtres » (le seul mot, partagé avec le Réseau). Le score est un filtre comme les autres : un seuil (défaut **70+**), « toutes les notées », ou une corbeille (écartées, non notées) — jamais cumulés ; les en-têtes de groupe sont les seuls repères de palier. Chapeau : « N nouveaux depuis ton dernier passage », jamais le total du catalogue. Plus de rangée de pastilles.
- **Rangée agenda (Aujourd'hui)** : même grille, sans panneau — la respiration vient de l'espace. Variantes `.ag-row-scored`,
  `.ag-row-act` (bouton Relancer), `.ag-row-sm` (tuile compacte).
- **Carte kanban** : `--bg-card` + bordure, barre de statut 3 px à gauche (modèle Huntr), titre 13/600 sur 2 lignes,
  société (prioritaire) · lieu (rogné), badge d'âge mono ou « N j sans action », score. Survol = `--bg-raised` + `--line-strong`
  (palier de surface, pas d'ombre). Saisie : la carte reste à sa place, vidée (trait pointillé) — c'est son emplacement ;
  on tient une copie dans une couche au-dessus de la page (`--z-drag`), soulevée (`--sh-3`), inclinée de 3° autour du point
  de saisie. L'emplacement de dépose est la carte telle qu'elle arrivera (même contenu, donc même taille), vidée ; il
  s'ouvre une fois, au rang où le tableau la rangera (la colonne défile pour le montrer s'il est hors de vue). Traits du
  glisser-déposer au plancher du texte, 4,5:1 (`--drop-line`, `--ghost-line`).
- **En-tête de colonne** : point, titre (`h2`), compteur mono — « n/limite » quand la colonne a une limite d'en-cours,
  ambre dès qu'elle est atteinte (un signal, jamais un blocage) —, réglages « ⋯ » (limite, replier). Colonne repliée :
  étiquette verticale + compteur, toujours cible de dépose.
- **Couloirs** (option « Couloirs » : aucun, par espace, par priorité) : un en-tête repliable par couloir, les cellules à la
  même hauteur d'une colonne à l'autre (subgrid), l'en-tête des colonnes collant. Un couloir de deux cartes ou moins
  s'ouvre replié, sauf celui de l'espace courant.
- **Fiche (modal centré)** : `--modal-w` 880 px (940 ≥ 1440), voile `--scrim` flouté 7 px (le flou n'est pas animé), entrée scale 0.98 → 1.
  En-tête : référence courte (8 hex, UUID en `title`) / société / espace, bouton Annonce, Fermer. Corps : titre, callout accent
  « Pourquoi ce score », « Ton réseau ici » (rangées plates), description ≤ 64 ch, timeline, notes. Colonne méta 264 px : score 26 px mono
  (sans jauge : le chiffre suffit), propriétés en grille bordée, actions empilées, rappel des raccourcis. Échap ferme, focus rendu à l'ouvreur, shell `inert`.
- **⌘K** : cmdk, `--bg-raised`, 600 px, groupes Navigation / Actions / Offres, texte ≥ `ink-3`.
- **Topbar** : sélecteur d'espace, recherche ⌘K (sans badge de raccourci), **un seul bouton « Scanner »** (statut + dernier scan). Pas d'aide « ? » ni de
  badge kbd décoratif : les raccourcis fonctionnent, ils ne s'affichent pas. La sidebar ne montre que « Dernier scan … », sans bouton. Pied de sidebar :
  le bloc profil (avatar plat + intitulé court, table `profile`) est **l'entrée des Réglages** (lien, état actif comme la nav) ; la déconnexion est à côté. Réglages n'est pas dans la nav.
- **Réglages** : chips neutres (`--bg-card` + `--line`) ; le badge d'effet du champ porte seul la couleur ; le « × » d'un mot-clé
  exclu rougit au survol.
- **Menus de filtre** : `role="menu"` / `menuitemradio`, ↑/↓, Échap rend le focus au bouton. Les menus à sections de l'Inbox (`FilterMenu`) : sections `role="group"` titrées (11,5 px / 500 / `ink-3`, comme les groupes de ⌘K), compteur mono à droite, cases `menuitemcheckbox` qui laissent le menu ouvert. Aucune animation.
- **Boutons** : `.btn` 32 px (`.btn-sm` 27), `.btn-primary` accent-solid, `.btn-ghost` bordé, `.btn-subtle` nu, `.btn-block` pleine largeur.
  Une seule vocabulaire d'icônes : SVG monoligne (jamais de flèche/coche en texte, jamais d'emoji).
- **Champs** : `.field-in` sur `--bg-card`, placeholder `ink-3`, focus = bordure `--accent-line` **et** anneau `:focus-visible` global
  (accent 75 %, 2 px, offset 1 px) — la bordure seule ne tient pas 3:1.
- **Toast** : sonner bas-centre, classes `.toast*` à tokens (`--bg-raised`, `--line-strong`, `--sh-2`), action « Annuler » pour Ignorer / Wishlist / Archiver.
- **Squelette** : `.sk` pendant le bootstrap Supabase.
- **Réseau (28/09)** — même grammaire que l'Inbox et la fiche d'offre, pas de design propre :
  - **Une personne est RONDE, une organisation CARRÉE** : avatar d'initiales rond (`.r-avatar`, même teinte dérivée du nom
    que les tuiles ; « ? » neutre quand seul un descripteur est connu) ; organisations = `.tile`.
  - **Rangée contact** (`.feed-row.r-row`) : avatar | nom 13.5/600 (+ badge pointillé ambre « nom à compléter ») · poste ·
    organisation · lieu · groupes · tags | à droite : rappel proche, « N offres » (accent), dernier échange avec point de
    fraîcheur (vert ≤ 60 j, ambre ≤ 100 j, rouge au-delà, gris jamais daté). ≤ 640 px : l'état passe sous le nom.
  - **Groupes** : chips `.tier` avec point `--grp-*` (cyan, green, amber, coral, violet), « Tous » en accent ; en-tête du
    groupe sélectionné (renommer au clic, « Ajouter des contacts », suppression en deux temps, jamais de `confirm()`).
  - **Puce de lien** (`.r-rel`) : Y travaille (vert `--ok`) · Stage (bleu) · Y a travaillé (neutre) · Connaît quelqu'un
    (violet) · À préciser (ambre pointillé). Selon l'organisation : école → Y étudie / Y a étudié, club → Membre.
    Dans la fiche, la puce EST le sélecteur (`.r-rel-select`, un `<select>` habillé) : une chose à lire, une à changer.
    La citation qui justifie le type s'affiche en `.r-quote` (italique, filet gauche, `ink-3`).
  - **Fiche contact** : le cadre `.modal` de la fiche d'offre ; crumb « Réseau / organisation actuelle » ; callout accent
    « Ce que tu sais » (résumé) ; sections Organisations, Offres ouvertes chez ses organisations, À garder en tête,
    Interactions (timeline `.tl-event`), Rappels, Personnes liées ; méta : jours depuis le dernier échange (mono 26 px teinté
    à la fraîcheur), rencontre, cadence, coordonnées, groupes, tags. **≤ 720 px : le nom d'abord** (exception assumée à
    « méta d'abord » : la méta d'un contact est longue, celle d'une offre tient en un score).
  - **Capture** : entrée de sidebar (`square-pen`), page du shell `/capture` — note dans un `.panel` à gauche,
    « Dernières captures » en rangées agenda à droite (≥ 1100 px, empilées en dessous) ; au téléphone, `/capture` sert
    la page légère hors shell (réécriture selon l'appareil) ; `n` y mène depuis tout écran ; saisie → lecture → validation
    champ par champ (cases à cocher, lien à préciser en pointillé ambre, « déduit : … » pour une fin de poste proposée) →
    « Créer la fiche » / « Ajouter à la fiche » ; barre d'action collante opaque.
  - **Aujourd'hui** : bloc « Réseau » dans la colonne droite (rangées agenda avec avatar rond) + bandeau accent
    « N signaux bien notés (70+) où tu as un contact → » vers l'Inbox filtrée (`?reseau=1`, filtre « Avec un contact »).

## Motion

CSS uniquement, une courbe (`--ease` ease-out-quint) et une échelle : `--t-fast` 120 · `--t-med` 190 · `--t-page` 200 · `--t-enter` 220 ·
`--t-modal` 180 · `--t-stagger` 26 ms. Transition de page = crossfade + 6 px ; entrée de liste = fade + 4 px, décalage plafonné
à 8 items ; rangée triée = glissement latéral 160 ms ; modal = scale 0.98 → 1. Transform/opacity seulement (le flou du voile
est posé, pas animé). `prefers-reduced-motion` : tout passe en instantané.
Exceptions, au Pipeline seulement. La carte tenue en main se soulève sur un ressort court (`--spring`, `--t-spring` 290 ms,
rebond 0,3). L'emplacement de dépose anime sa hauteur (rangée de grille 0fr → 1fr, 160 ms) parce que la colonne doit
grandir. Deux trajets sont lancés par script, en `transform` seul, et lisent leur durée et leur courbe dans `tokens.css`
(jamais recopiées en JS ; le build réécrit « 220ms » en « .22s ») : la carte lâchée qui rejoint sa place (`--t-drop`) et
les cartes voisines qui glissent quand un emplacement se referme (`--t-med`). Rien n'est animé pour un déplacement au clavier.
Seconde exception, l'interrupteur (`components/ui/switch.tsx`, demande de Ben du 17/10) : ressort court `--ease-spring`
(période 220 ms, rebond 0,38 → ≈ 1 px de dépassement sur sa course de 14 px ; `--t-switch` 320 ms, la queue au-delà de 220 ms
est sous le pixel ; échantillonné par `scripts/design/spring.mjs`). La pastille glisse en `transform` et s'étire en LARGEUR
du côté où elle va (jamais `scaleX`, qui déformerait ses bouts ronds) : ses deux bords sont deux longueurs animées, le bord
arrière part `--t-switch-lag` (35 ms) après l'avant. À l'appui elle s'élargit de 5 px en `--t-press` (80 ms) ; relâcher hors
de l'étiquette annule. Mouvement réduit : bascule nette, ni étirement ni rebond. Labo : `docs/kanban/interrupteurs/labo.html`.

## Interdits

Gradients décoratifs (le seul dégradé est la tuile d'initiales, deux arrêts de la même teinte), glow néon, ombres au survol ou en
décoration, flou de fond décoratif (la topbar est opaque : rien ne défile dessous), valeurs de couleur / rayon / z-index en dur
hors tokens (y compris en classes Tailwind arbitraires), texte informatif < 11 px, `display:none` sur un libellé de contrôle,
placeholder sans `aria-label`, spinners quand l'optimistic UI suffit, images / favicons distants (logos = initiales CSS).

## UX writing — glossaire (un mot par objet)

- **signal** : une offre pas encore triée (Inbox, bloc « À trier » d'Aujourd'hui, toasts « Signal ignoré », raccourcis j/k).
- **offre** : l'objet en général (Réglages « Exclut des offres », compteurs, ⌘K « Offres », fiche « Fiche de l'offre »).
- **annonce** : la page d'origine (bouton « Annonce », lien du titre « Ouvrir l'annonce »).
- **candidature** : une carte du Pipeline (« candidatures actives », « Ajouter une candidature dans Wishlist »).
- « opportunité » ne vit plus que dans le code (`Opportunity`, table `opportunity`).
- **contact** : une personne du Réseau (jamais « relation », jamais « lead »).
- **organisation** : là où un contact travaille, étudie ou est membre (côté offre, on dit « entreprise » ; « Lier à une
  organisation » relie les deux par un alias explicite).
- **rappel** : une chose à faire pour un contact (anniversaire, relance, événement) ; **rencontre** : ce que la Capture
  enregistre (« Noter une rencontre ») ; **dernier échange** : la date du dernier contact réel (une simple note ne la bouge pas).
Motion : le stagger d'entrée des listes ne joue qu'au premier montage d'une page (`useEntrance`), jamais au changement d'espace ou de filtre.
