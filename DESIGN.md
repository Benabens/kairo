# Design

Système visuel du Career CRM (`app/`), tel qu'il est **réellement codé** dans `app/src/app/globals.css`
(porté de la maquette validée `mockups/claude-v3/tokens.css`). Ce fichier documente l'intention ; le CSS fait foi.
Références : `design-refs/linear-issue-detail-dark.png` (vibe), `design-refs/huntr-kanban-wishlist-applied.png`
(modèle fonctionnel du kanban, transposé dark).
**Tokens : `app/src/styles/tokens.css` (source unique, partagée avec la landing — `docs/DESIGN-SYSTEM.md`).** Passe UX n°2 du 28/09
(`docs/audit-ux-2026-09-v2.md`) : sélecteur d'espace = **GlassMenu**, le menu « verre dépoli » (`shell/glass-menu.tsx`, seule exception au
« pas de glass », touches 1/2/3, dock bas-centré ≤ 640 px) ; glossaire étendu (*source*, *noter / notation*, *l'IA*, *entreprise*). Dernière mise à jour : audit design 09/2026 (`docs/audit-design-2026-09.md`), décisions de Ben sur ses propositions (#38) et espace Réseau (28/09, `docs/RESEAU.md`).

## DA « AIApply » (proposition du 25/10, choix de Ben du 26/10 — branche `ux-aiapply`, PR #84, pas encore fusionnée)

Rapport : `docs/refonte-aiapply/RAPPORT.md` ; captures `design-refs/aiapply/` (référence) et `design-refs/aiapply/choix-ben-26-10/`
(choix). Sur la branche, ce qui suit **remplace** les sections plus bas ; main reste la refonte « Kravio » jusqu'à la fusion.
- **Shell** : fond `--bg-canvas` derrière deux panneaux flottants à rayon 16 (`--r-5`) — la **sidebar « C »** de 216 px
  (logo v9, « Rechercher ⌘K », libellés en ligne, compteurs dans le libellé « Pipeline · 9 », pastilles violettes
  `--badge` = l'accent sur Aujourd'hui et Inbox seulement, pas de titres de section, « Dernier scan », avatar → menu du
  compte) et la page. ≤ 920 px : rail d'icônes de 64 px, libellé en bulle.
  **Repliable** au-dessus de 920 px (17/11) : bouton à droite du logo ou ⌘\ (Ctrl+\), jamais pendant une saisie → rail
  de 56 px (icônes à la même place, libellé en bulle, compteur réduit à un point) ; choix gardé sur l'appareil
  (`kairo.sidebar`, `data-sidebar` sur <html> avant le premier rendu, `lib/sidebar.ts`) ; un clic glisse en `--t-med`,
  le raccourci change d'un coup. Entretiens / Entraînement : la navigation est une barre d'onglets en tête de page
  (`SpaceFrame`), plus une deuxième colonne ; seuls les filtres d'un espace gardent une colonne à gauche. Plus de topbar : chaque page porte son en-tête,
  `PageTools` à droite (quota de l'IA, sélecteur d'espace, « Scanner » en pilule).
- **Typo** : Outfit partout, chiffres compris (400 texte / 500 libellés / 600 titres) ; JetBrains Mono seulement pour le
  code (`--font-code` : éditeur des Entretiens, extraits, `code` / `pre`).
- **Couleur** : accent = le périwinkle de Kairo ; « Postuler » en pilule verte (`--go-solid`, `.btn-go`) ; action
  destructive en texte rouge (`.btn-text.danger`). Sombre à l'ouverture, clair au choix.
- **Inbox** : la structure de main (titre, chapeau, barre « une ligne », puces, en-têtes de palier) et un tableau sans bord
  (`.jobs-thead` / `.jobs-row`) : **la note d'abord** (pastille ★ teintée au palier), entreprise + statut en couleur,
  intitulé + raison de la note + lieu · type · marques, échéance, actions toujours visibles (Ignorer · Wishlist ·
  Postuler, colonne à largeur fixe). « Postuler » ouvrait la fiche et lançait le copilote (retiré le 02/12/2026 :
  l'Inbox garde Ignorer · Wishlist).
- **Fiche** : logo 50 px, puces grises (`.fit-chip`), badge « 90/100 | Excellent » au palier (`.fit-badge`), actions en
  ligne, colonne grise collante (`.fit-aside` : « Pourquoi ce score », « Exigences » = Ce qui colle / Écarts), « En bref ».
- **Courrier** : liste (`.mail-item`, étiquettes pastel `.mtag`) + volet de lecture (`.mail-pane`), état vide ;
  `/courrier?mail=<id>` ouvre un e-mail.
- **Segments** (`.seg`) : onglets soulignés avec compteur en pastille. Cartes et sections : rayon 16, sans ombre.
- **Contraste** : tout texte ≥ 4,5:1 mesuré sur le rendu, deux thèmes (`docs/refonte-aiapply/contrastes.txt`).

## Theme

**Deux thèmes (refonte « Kravio », choix de Ben du 17/10/2026 — `docs/refonte/RAPPORT.md`).** **Sombre par défaut**
(ci-dessous) ; **clair** au choix, dans la carte du compte (bas de la sidebar) et Réglages › Apparence. Mécanique : `data-theme`
sur `<html>` (`lib/theme.ts`, `lib/theme-client.ts`), choix gardé sur l'appareil (localStorage `kairo-theme`), posé par un script
inline avant le premier rendu (aucun flash) ; `?theme=light|dark` dans l'adresse impose un thème à une page sans rien garder.
Pendant la bascule, les transitions sont coupées le temps d'un rendu (sauf l'interrupteur actionné) : l'écran change d'un coup.
Les tokens du clair sont dans `tokens.css` › `:root[data-theme="light"]` — mêmes NOMS, autres valeurs : page oklch 98,4 %,
sidebar et `--bg-inset` 97,1 %, cartes blanches, bords 91,5 %, encres ink 21 % → ink-4 52 % (≥ 4,5:1 mesuré), **accent =
le périwinkle de Kairo** assombri (oklch 48-50 % 0.17-0.18 274 ; blanc dessus 6,2:1), sémantique, paliers de score, statuts
et groupes assombris pour tenir sur blanc. Aucun composant ne connaît le thème, sauf trois retouches de surface en CSS
(colonnes du Pipeline sur l'inset, voile plus léger, tuiles sans liseré). Mesures : `docs/refonte/contrastes.txt`.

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
- **Tuiles logo** : initiales sur teinte dérivée du nom (`--th`), jamais d'image distante — **une exception, demandée par Ben le
  21/10 : la page Entreprises** pose sur la tuile l'icône publique du site de l'employeur (`/favicon.ico`), seulement quand
  l'annonce prouve ce site (page carrière du registre servie par son domaine, `lib/company-logo.ts`), chargée sans référent ; elle
  ne s'affiche qu'une fois chargée, la tuile reste dessous.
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
réglage « Exclut des offres », « poste principal »), jamais à un titre — **une exception, décidée par Ben le 17/10 (refonte) :
les trois titres de section de la sidebar** (NAVIGATION · ANALYSE · SUPPORT), petites capitales 11 px / 600 / `ink-4`, comme la
référence. Nulle part ailleurs.
Sur grand écran, l'échelle monte d'un cran (`--fs-root` 67.5 % ≥ 1440 px, 70 % ≥ 1728 px) — c'est le seul point où la typo dépend du viewport.

## Layout

- Shell fixe : sidebar 234 px (250 ≥ 1440) + zone principale ; le scroll vit dans chaque page (`.scroll`), jamais sur `body`.
  Seul le shell verrouille le document (`body:has(> .app)`) : les pages hors shell (accueil, connexion, pages légales, aide,
  Capture rapide) défilent comme une page web (audit du 18/10). Hauteurs du shell en `dvh` (iPhone : `100vh` passe sous la barre).
- Contenu centré `--content-max` 1120 px (1500 ≥ 1440, 1580 ≥ 1728), gouttières `--gutter`.
- Rayons : `--r-0` 4 · `--r-1` 6 · `--r-2` 8 (boutons, inputs, rangées) · `--r-3` 10 (cartes kanban, notes) · `--r-4` 12 (cartes d'écran, panneaux, modal, ⌘K ; 14 → 12 le 17/10).
- Z-index sémantique : `--z-sticky` 2 · `--z-nav` 10 · `--z-dropdown` 30 · `--z-drag` 40 · `--z-overlay` 50 · `--z-modal` 60 · `--z-cmdk` 70 · `--z-toast` 80.
- Responsive structurel : ≤ 1080 recherche en icône ; ≤ 920 sidebar en rail d'icônes (libellés `.sr-only`, jamais `display:none`) ;
  ≤ 860 rangées Inbox sans échéance ni actions flottantes ; ≤ 720 fiche d'offre en une colonne (le titre d'abord, puis la note, les propriétés sur deux colonnes et les actions), Réglages en une colonne,
  en-tête Pipeline qui s'enroule ; ≤ 640 le sélecteur d'espace (GlassMenu) quitte la topbar et devient un dock fixe bas-centré
  (les pages réservent 92 px en bas). Le Pipeline ne défile jamais horizontalement : il se range selon la largeur de SA page
  (requête de conteneur, pas la fenêtre) — six tuiles d'étape côte à côte dès 952 px, trois en dessous, deux sous 720 px ;
  son tableau perd l'historique par ligne sous 1180 px (il reste sur la ligne de l'entreprise), la date d'envoi sous 900 px,
  et se lit en blocs (poste, pastille) sous 720 px.
  ≤ 480 : « Annonce » de l'en-tête de la fiche ne garde que sa flèche (le nom reste lu), ⌘K tait l'espace, la page d'une offre
  tait l'espace dans son fil.
- Écrans tactiles (`pointer: coarse`) : cibles ≥ 44 px (boutons, filtres, chips, liens de navigation), sans changer le rendu souris.

## Components

- **Feed row (Inbox)** : rangée dense (pas une carte) dans un `.panel`, `border-top` 1 px ; pill de score mono teintée au palier,
  tuile initiales, titre 13.5/600 = **vrai lien vers la fiche** (`/offres/<id>`, étiré sur toute la ligne depuis le 21/10 ; l'annonce
  d'origine : bouton ↗, touche « o », et la fiche), raison LLM 12 `ink-2` sur une ligne, méta 11.5 `ink-4`
  (`ink-2` quand la rangée est sélectionnée), **échéance à droite seulement si une date est connue** (colonne fixe 104 px ;
  sans date : rien — « Rolling » ne se lit que dans la fiche). Sélection clavier = `--accent-soft` + barre accent 2 px (inset).
  Actions (Wishlist / Ignorer / Annonce) au survol ou à la sélection, ≥ 861 px seulement ; ≥ 1100 px elles se posent à gauche
  de l'échéance, qui reste lisible. **Barre de filtres (13/10, décision de Ben : « une ligne »)** : « Filtrer » (sections Score, Type, Source, Échéance, Et aussi) · « Affichage » (Tri, Grouper) · à droite « N affichés · N mis de côté » (lien vers la ligne sous la liste) ; les filtres actifs en **chips retirables** sous la barre + « Effacer les filtres » (le seul mot, partagé avec le Réseau). Le score est un filtre comme les autres : un seuil (défaut **70+**), « toutes les notées », ou une corbeille (écartées, non notées) — jamais cumulés ; les en-têtes de groupe sont les seuls repères de palier. Chapeau : « N nouveaux depuis ton dernier passage », jamais le total du catalogue. Plus de rangée de pastilles.
- **Carte d'écran (`.dcard`, refonte du 17/10)** : `--bg-panel` + bord 1 px `--line` + `--r-4`, aucune ombre. En-tête de 50 px :
  icône monoligne `ink-3`, titre 13 / 600, compteur mono, à droite un lien (« Ouvrir l'Inbox → ») ou un segment. Dedans, des
  rangées agenda (`.dlist .ag-row`) — **jamais de carte dans une carte**. Pied facultatif (`.dcard-foot`). États vides en phrase
  (`.dempty`) : ce qui manque et où aller. Réglages : chaque section est une carte ; une section dans une section redevient un filet.
- **Segment (`.seg`)** : pilule sur `--bg-inset`, bouton actif en accent plein (texte blanc), compteur mono facultatif ; `aria-pressed`.
  Sert à filtrer une carte (Où j'en suis : Tout · Oui · Non · En cours) ou à changer sa vue (Agenda : Semaine · 12 jours).
- **Rangée agenda** : même grille que l'Inbox, sans panneau propre — `.ag-row-scored` (score puis échéance), `.ag-row-act`
  (bouton), `.ag-row-sm` (tuile compacte). La rangée d'une offre est un vrai lien vers sa fiche (titre étiré, `.has-olink`) ;
  Entrée / Espace au clavier = la fiche, Cmd / Ctrl + Entrée = sa page dans un nouvel onglet.
- **Aujourd'hui (choix de Ben du 17/10 : « pas de bling-bling, pas de théâtre de productivité » ; 28/10 : « À faire » retiré)** :
  titre « Aujourd'hui » + la date et l'espace ; aucun chiffre décoratif, aucun graphique. Cinq cartes, dans l'ordre de lecture :
  **Meilleures offres** (les 5 signaux les mieux notés pas encore triés, jours restants avant la date limite) · **Où j'en suis**
  (candidatures envoyées, dernières nouvelles d'abord ; l'issue en pastille icône + mot : oui = entretien / offre, non = refus /
  sans nouvelles, en cours) · **Échéances** (12 prochains jours, la même source que la page Échéances : jamais une date limite
  d'offre, jamais une échéance passée, ni « en retard » ni rouge ; aujourd'hui en ambre) · **Réseau** (encart : signaux 70+ où tu
  as un contact, trois rappels) · **Agenda** (pleine largeur : semaine en sept colonnes, aujourd'hui en pastille accent, ou liste
  sur 12 jours). Deux colonnes 7 / 5 ≥ 1100 px (gauche : Meilleures offres, Où j'en suis ; droite : Échéances, Réseau), chacune
  empile ses cartes À LEUR HAUTEUR — une carte ne s'étire jamais sur sa voisine (retour du 28/10 : « immense pour rien ») ; une
  colonne en dessous ; ≤ 760 px la semaine devient une liste (jours vides tus). Logique pure : `lib/dashboard.ts` (tests). Plus de
  relances déduites sur Aujourd'hui ni dans la pastille de la sidebar (elle compte les échéances du jour) : la relance suggérée vit
  dans la fiche (« Prochaine action »), jamais en liste, et laisse la place à « valider le refus reçu par e-mail » quand un refus
  attend. Les tâches écrites dans l'ancien « À faire » restent en base (`todo`, 130 ; export du compte), plus affichées.
- **Case** d'une échéance (`components/ui/check.tsx`, pas un interrupteur : on atteste, règle des interrupteurs du 17/10) : vraie
  case native invisible au-dessus d'un dessin qui ne capte pas le pointeur ; elle se remplit d'accent, la coche se trace
  (`stroke-dashoffset`, 180 ms).
- **Pipeline en entonnoir** (choix de Ben du 28/10, labo « suivi », il remplace le kanban : « mille cartes dans une colonne ») :
  six **tuiles d'étape** (Wishlist, Candidaté, Réponse, Entretien, Offre, Refusés et sans nouvelles — celle-ci en pointillé) :
  point de statut, nom, compte (« n/limite » quand l'étape a une limite d'en-cours, ambre dès qu'elle est atteinte — un signal,
  jamais un blocage), ce que l'étape demande (« 46 relances en retard » en rouge, « 1 action pour aujourd'hui » en ambre).
  Les tuiles sont des onglets (flèches, Début, Fin ; `?col=<étape>` dans l'adresse) et des cibles de dépose ; « ⋯ » règle la
  limite. Dessous, **la liste de l'étape** = le tableau d'Entreprises (`components/companies/book-table.tsx`, un seul
  composant pour les deux pages) réduit à l'espace et à l'étape, groupé par entreprise, une ligne de texte par candidature
  (`.ent-table.dense`). La colonne **Étape** remplace « Étape atteinte » et « Issue » : une **pastille** (point + statut,
  menu des cinq étapes puis Refusé / Sans nouvelles) et la prochaine action à côté (rouge en retard, ambre aujourd'hui ;
  un lien quand elle reprend un dossier). La ligne d'une entreprise mène à son **historique dans Entreprises**. Glisser
  une ligne sur une tuile (souris) la déplace ; au doigt et au clavier, la pastille ; `[` `]` sur une ligne ; rien d'animé.
  Le filtre cherche dans toutes les étapes. La barre latérale compte ce qui est en cours (Réponse + Entretien + Offre).
- **Couloirs** (option « Couloirs » : aucun, par espace, par priorité) : un en-tête repliable par couloir, les cellules à la
  même hauteur d'une colonne à l'autre (subgrid), l'en-tête des colonnes collant. Un couloir de deux cartes ou moins
  s'ouvre replié, sauf celui de l'espace courant.
- **Une offre = un vrai lien** (21/10 ; geste du nouvel onglet changé par Ben le 26/10) : partout où une offre se clique (Inbox, Aujourd'hui, Pipeline, Échéances, Entreprises, Courrier, Réseau, Entretiens, historique, ⌘K), c'est un `<a>` (`components/ui/offer-link.tsx`). Clic simple (et Entrée) = intercepté : la fiche en fenêtre, l'adresse devient celle de l'offre (retour arrière = fermer, `lib/offer-nav.tsx`). Le lien lui-même mène à l'**annonce d'origine** (`href` = l'adresse http(s) de l'annonce, `target=_blank`, `rel=noopener noreferrer`) : Cmd / Ctrl / Maj + clic, molette, « Ouvrir dans un nouvel onglet » ouvrent l'annonce ; sans annonce lisible (`offerLinkTarget`, jamais `javascript:` ni `data:`), la page de l'offre. Un bouton nommé « Fiche » garde la fiche (`url={null}`). Dans une rangée, le lien est étiré (`.olink-stretch`), les boutons passent au-dessus ; la rangée garde le focus clavier. Carte du Pipeline : le titre est le lien, la carte reste la poignée du glisser-déposer.
  Courrier, Réseau, Entretiens, historique, ⌘K), c'est un `<a href="/offres/<id>">` (`components/ui/offer-link.tsx`). Clic simple = la
  fiche en fenêtre, l'adresse devient celle de l'offre (retour arrière = fermer, `lib/offer-nav.tsx`) ; Cmd / Ctrl / Maj + clic, molette,
  « Ouvrir dans un nouvel onglet » = la page de l'offre. Dans une rangée, le lien est étiré (`.olink-stretch`), les boutons passent
  au-dessus ; la rangée garde le focus clavier. Carte du Pipeline : le titre est le lien, la carte reste la poignée du glisser-déposer.
- **Fiche d'une offre** (fenêtre et page `/offres/<id>`, refonte du 21/10, `OfferFiche`) : `--modal-w` 880 px (940 ≥ 1440), voile
  `--scrim` flouté 7 px (le flou n'est pas animé), entrée scale 0.98 → 1. En-tête de la fenêtre : espace / « Signal » ou « Candidature »,
  copier le lien, page complète, Annonce, Fermer. Grille : en tête le titre (21 px, 22 en page) puis tuile + entreprise (600, `ink`, soulignée : lien vers la page Entreprises filtrée sur elle) · lieu,
  puis l'état de l'offre hors d'elle (en process, déjà postulé, **retirée = un encadré court en pointillé sur `--bg-inset`, pas une
  section**) ; à droite (272 px) la note 26 px mono, les propriétés (`<dl>` : date limite, type, espace, rémunération, lieu, source,
  publiée), les actions — **collantes pendant la lecture** ; dessous, « Pourquoi ce score » (≤ 72 ch), éligibilité, réseau, dossier,
  **description rendue** (`lib/annonce-text.ts` : intertitres 13 / 600 `ink`, paragraphes ≤ 68 ch, puces `ink-4`, liens accent ; jamais de
  HTML de l'annonce inséré), timeline, notes ; une candidature garde le texte de l'annonce replié en bas. ≤ 720 px : le titre d'abord,
  puis la note, les propriétés sur deux colonnes et les actions, puis le reste. Échap ferme, focus rendu à l'ouvreur, shell `inert`.
  La page : la même fiche dans un panneau, sous une barre (fil « Inbox ou Pipeline / espace / signal », copier le lien, Annonce).
- **⌘K** : cmdk, `--bg-raised`, 600 px, groupes Navigation / Actions / Contacts / Entreprises / Offres / Annonces retirées, texte
  ≥ `ink-3`. Une offre = **une ligne** (pastille de note alignée, titre rogné, entreprise · lieu rognés après lui, marque
  d'historique de l'entreprise, espace s'il n'est pas celui de l'écran, « Retirée ») ; les annonces retirées toujours sous les
  ouvertes. Une entreprise où une candidature est partie porte la marque d'historique à droite (non cliquable à part) et mène à
  la page Entreprises filtrée sur elle. Pied : « ↵ ouvrir la fiche · ⌘↵ nouvel onglet ».
- **Page Entreprises (21/10, demande de Ben : « un grand tableau Excel… surtout Ctrl+F »)** : un vrai `<table>`, TOUTES les lignes
  dans la page (ni virtualisation, ni groupe replié, ni texte au seul survol — les cellules s'enroulent, rien n'est rogné), une
  ligne par candidature envoyée (Wishlist sur interrupteur), groupée par entreprise sous une ligne de synthèse (`--bg-card`) ;
  chaque ligne redit le nom de l'entreprise (et celui de l'offre s'il est autre), la synthèse tous ses noms : Ctrl+F « amazon »
  trouve aussi la ligne AWS. En-tête (`--bg-inset`) et colonne Entreprise collants, fonds opaques ; la zone défile dans les deux
  sens (région focalisable), jamais la page ; colonnes : Entreprise · Poste (type, lieu, lien d'annonce dessous) · Envoyée le ·
  Étape atteinte · Issue (pastille de statut) · Refus le · Où ça a bloqué · Repostuler (délai dessous) — tout tient en 1440.
  Tri par en-tête (`aria-sort`), filtre (« / »), export CSV (« ; », dates AAAA-MM-JJ, formules neutralisées). Logique pure :
  `lib/company-book.ts`.
- **Marque d'historique** (`hist-mark`) : la dernière issue et sa date en clair (« Refus le 12/03 pour SDE Intern · repostuler dès le
  12/09 ») ; le même poste qu'une candidature partie se dit plus fort, ton `same` (fond `--warn` 13 %, texte mêlé d'`--ink`, 650) —
  jamais rouge : aucun effet sur la note.
- **Page Leviers (26/10, `components/leviers/`)** : ce qui renforce le dossier, à côté des candidatures. Un panneau de rangées par
  état (En cours · Pas commencés · Faits · Abandonnés, ces deux-là repliés à l'arrivée), triées par prochaine échéance ; une rangée =
  chevron (détails), titre + méta « type · pour … · fiche liée », échéance (date mono, `--danger` ≤ 3 j ou passée, `--warn` ≤ 7 j),
  état (point + mot). **Valeur éditable** (`Editable`) : un vrai bouton qui a l'air d'un texte ; double-clic, Entrée, Espace ou F2
  l'ouvrent, un simple clic de souris non (le crayon du survol, si) ; au tactile un toucher ; Entrée enregistre, Échap annule, le focus
  revient ; aide « Double-clic sur un champ pour le modifier » sous l'en-tête. Ajout = une ligne au-dessus de la liste (pas de
  modale) ; suppression = toast « Annuler ». « À ajouter en un clic » (suggestions curées) replié dès qu'il y a un levier.
- **Topbar (refonte du 17/10)** : fil d'Ariane « espace / écran » à gauche (« Tous les espaces » sur Réseau, Capture, Entretiens, Mon CV, Réglages), à
  droite le sélecteur d'espace (menu verre) et **un seul bouton « Scanner »** (statut + dernier scan). **Ni cloche ni engrenage**
  (choix de Ben) : Aujourd'hui dit ce qui t'attend, Réglages vit dans la sidebar.
- **Sidebar (refonte du 17/10)** : logo ; **recherche** « Rechercher… ⌘K » (ouvre la palette) ; sections titrées Navigation (Aujourd'hui,
  Inbox, Pipeline, Entretiens, Mon CV, Réseau, Capture) · Analyse (Candidatures, Sources : sections de Réglages) · Support (Aide, Réglages, en pied) ;
  le Pipeline compte ce qui est en cours (lien `/pipeline?col=<étape>` pour montrer une étape). Item actif = carte `--bg-panel` bordée (plus de barre accent). « Dernier
  scan … » sans bouton. **Carte du compte** en pied : avatar plat, nom / e-mail, badge du plan (« Owner »), menu (thème clair,
  Réglages, Aide, déconnexion ; Échap le ferme et rend le focus).
- **Réglages** : chips neutres (`--bg-card` + `--line`) ; le badge d'effet du champ porte seul la couleur ; le « × » d'un mot-clé
  exclu rougit au survol.
- **Menus de filtre** : `role="menu"` / `menuitemradio`, ↑/↓, Échap rend le focus au bouton. Les menus à sections de l'Inbox (`FilterMenu`) : sections `role="group"` titrées (11,5 px / 500 / `ink-3`, comme les groupes de ⌘K), compteur mono à droite, cases `menuitemcheckbox` qui laissent le menu ouvert. Aucune animation.
- **Boutons** : `.btn` 32 px (`.btn-sm` 27), `.btn-primary` accent-solid, `.btn-ghost` bordé, `.btn-subtle` nu, `.btn-block` pleine largeur.
  Une seule vocabulaire d'icônes : SVG monoligne (jamais de flèche/coche en texte, jamais d'emoji).
- **Champs** : `.field-in` sur `--bg-card`, **bord `--field-line` (≥ 3:1 sur tout fond, deux thèmes, mesuré : `docs/refonte/bords-champs.txt`)**,
  `ink-3` au survol, placeholder `ink-3`, focus = bord `--accent` **et** anneau `:focus-visible` global (accent 75 %, 2 px, offset 1 px).
  Même bord pour les notes, les réponses modifiables du dossier et la recherche de la sidebar.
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
    à la fraîcheur), rencontre, cadence, coordonnées, groupes, tags. **≤ 720 px : le nom d'abord**, comme le titre de la
    fiche d'offre depuis le 21/10.
  - **Capture** : entrée de sidebar (`square-pen`), page du shell `/capture` — note dans un `.panel` à gauche,
    « Dernières captures » en rangées agenda à droite (≥ 1100 px, empilées en dessous) ; au téléphone, `/capture` sert
    la page légère hors shell (réécriture selon l'appareil) ; `n` y mène depuis tout écran ; saisie → lecture → validation
    champ par champ (cases à cocher, lien à préciser en pointillé ambre, « déduit : … » pour une fin de poste proposée) →
    « Créer la fiche » / « Ajouter à la fiche » ; barre d'action collante opaque.
  - **Chemins (20/10, `/reseau/chemins`)** : onglets « Contacts · Chemins » soulignés dans l'en-tête du Réseau ;
    recherche d'une entreprise (datalist : organisations du Réseau, entreprises des candidatures) ; à gauche les
    panneaux Chemins / À confirmer / Sans chemin, à droite (340 px, empilée sous 1100 px) Ton parcours et Ton
    carnet. Rangée de chemin : degré en étiquette mono (1er vert `--ok`, 2e accent, 3e neutre) | avatar | phrase
    (noms en ink, « comment » en ink-3, flèches ink-4, fin en ink) + « lien fort / moyen / faible · Preuves : … »
    + affinités en `.r-tag` + citations `.r-quote` | « Écrire à … » / « Demander à … » ; le brouillon s'ouvre
    dans la rangée (`.r-form`, tu / vous en `.seg`, « Copier » en primaire). Rien de présélectionné dans « Lier ».
  - **Aujourd'hui** : l'encart « Réseau » (carte) : « N signaux bien notés (70+) où tu as un contact → » vers l'Inbox filtrée
    (`?reseau=1`, filtre « Avec un contact »), puis les trois rappels les plus proches (« Fait » / « Ouvrir »).

- **Entretiens (19/10/2026, migration 142)** — même grammaire que l'Inbox et les cartes d'Aujourd'hui, pas de design propre :
  - **Liste** : rangées `.feed-row` dans un panneau, groupées par année (en-tête collant) ; tuile d'initiales, entreprise · poste,
    méta « type · plateforme · langage · durée · N exercices · Candidature », pastille de **résultat** (point coloré + mot :
    En attente pointillé ambre, Réussi vert, Refusé rouge, Sans nouvelles et Annulé neutres), date mono à droite.
  - **Formulaire** (ajout, modification) : dans un panneau en tête de page, **jamais une modale** ; deux colonnes, une sous
    720 px ; « facultatif » en `ink-3` après le libellé ; interrupteur « Me noter en process chez … » (pas une case).
  - **Fiche** : une PAGE (pas le modal des offres) : en-tête (tuile 38, entreprise, intitulé · poste) puis deux colonnes
    (≥ 1100 px) — exercices, captures, ressources, notes, ce que j'en retiens en cartes d'écran `.dcard` ; à droite les
    propriétés (grille bordée, résultat modifiable sur place), « Modifier », suppression en deux temps. Un exercice = une
    rangée dépliable (`<details>`, numéro dans un carré mono : l'ordre est réel) ; jamais de carte dans la carte.
  - **Captures** : vignettes 4/3, l'image entière dans un `<dialog>` natif (Échap ferme, focus rendu) ; URL signées de 5 min.
  - **S'entraîner** : barre (fil, minuteur, état du moteur Python) puis consigne à gauche / éditeur à droite (une colonne
    sous 1100 px, la page défile). Minuteur mono : ambre dans les cinq dernières minutes, rouge au-delà (« Temps écoulé »),
    annoncé aux lecteurs d'écran. Éditeur : zone de saisie native, numéros de ligne, JetBrains Mono **sans ligatures**
    (`->` reste `->`), pas de coloration ; Tab indente, Échap puis Tab sort. « Mes notes et ma réponse (à ouvrir après) » :
    replié par défaut, comme en conditions de test.
- **Entraînement (28/10/2026 ; banque de la 195 du 27/10, `styles/questions.css`)** — un espace à part, entrée de sidebar
  « Entraînement » (icône `level`) juste sous Entretiens : les questions vraiment tombées et la Préparation par entreprise.
  Entretiens garde l'historique des épreuves et MÈNE à l'Entraînement (`/entrainement`, `/entrainement/questions/<id>`,
  `/entrainement/serie`, `/entrainement/preparation/…` ; anciennes adresses `/entretiens/questions…` et
  `/entretiens/preparation…` en 308, filtres gardés).
  - **Colonne secondaire** (« sidebar dans la sidebar », 212 px, collante, sans fond), une par espace : Entretiens = Mes
    entretiens + « Questions » qui mène à l'Entraînement (flèche `arrow`, « Questions · <entreprise> » sur la fiche d'un
    entretien) ; Entraînement = Questions · Préparation, puis dans Questions des groupes titrés en casse normale, **les
    topics d'abord** (Ton profil · Autres topics · Type d'épreuve · Entreprises · État), une ligne par entrée avec son
    nombre, l'entrée active en `--accent-soft` + filet gauche accent. Un clic pose ou retire CE filtre et garde les autres.
    < 1000 px : les sections en onglets soulignés, le reste replié dans « Parcourir les questions » (entrées en puces).
  - **Liste par topic** (défaut ; aussi « Récentes », « À revoir d'abord ») : chaque question UNE fois, sous sa compétence
    principale (celle du filtre, sinon la première du profil, sinon sa première) ; en-tête de groupe `.group-head` avec le
    nombre, la marque « ton profil » et « S'entraîner » à droite ; les topics du profil d'abord, « Sans compétence » à la fin.
  - **Depuis un entretien** : « S'entraîner sur ces N questions » (en-tête des exercices, `?entretien=<id>`) ; « Réviser »
    d'une question ouvre sa fiche filtrée sur l'entretien (j / k y restent).
  - **Type d'épreuve partout** : étiquette neutre `.ivq-kind` (bord `--line-strong`, texte `ink-2`, le mot en entier) sur
    chaque rangée d'Entretiens, la fiche d'un entretien, chaque question ; la liste des entretiens se filtre par type
    (`?type=`) et se range par date ou par type (`?tri=type`), soulignés comme `.seg`.
  - **État d'une question** `.ivq-state` (point + mot, comme le résultat d'un entretien) : À revoir (ambre, pointillé),
    En cours (accent), Maîtrisée (vert). Dans la fiche : trois boutons radio (1 · 2 · 3).
  - **Compétence** `.ivq-tag` : bord plein = gardée ou posée par la personne ; **bord pointillé, texte `ink-3` = proposée
    par une règle**, avec sa raison (survol, lecteur d'écran, et en clair dans la fiche : « Proposée : mot « useEffect »
    dans la question ») — jamais une proposition montrée comme sûre. Fiche : Garder · Retirer (la proposition ne revient
    pas ; « remettre ») · ajouter par son nom (vocabulaire ou nom libre).
  - **Liste** : rangées `.feed-row` (tuile, question, « entreprise · type · question n sur N · format », compétences, état,
    dernière révision) ; recherche sur place (/), j / k, Entrée, Échap. **Fiche** : deux colonnes ≥ 1100 px comme la fiche
    d'un entretien (Énoncé seulement s'il existe, Ta réponse — une réponse orale en prose, du code en bloc —, À retravailler,
    Réponse modèle, Notes ; à droite l'état, les compétences, « Écrire le code » pour une question de code, la précédente /
    la suivante dans la liste filtrée). **S'entraîner** : une carte par question, Espace révèle, 1 · 2 · 3 marquent, → passe,
    barre de progression fine ; une question de code s'écrit dans le S'entraîner Python existant (nouvel onglet).
- **Entretiens › Préparation (20/10/2026, migration 143)** — une section de la colonne secondaire d'Entretiens (les onglets segmentés « Mes entretiens · Préparation » du 20/10 sont remplacés par cette colonne le 27/10) :
  - **Deux niveaux qui ne se confondent jamais** : étiquette `.lv` — « Vérifié · source officielle » (bord vert, coche),
    « Vérifié · tu l'as passé le … » (accent), « Non officiel · d'après des retours de candidats » (bord **pointillé** ambre,
    icône personnes). Un tour non officiel = carte `.prep-card.unofficial` : bord pointillé sur fond creusé (`--bg-inset`),
    texte en `ink-2`. Dans un tour vérifié, les retours de candidats vont dans un encadré à part, titré, jamais mêlés aux faits.
    Chaque fait porte ses sources (lien + « lu le … ») ; les citations exactes sont repliées (« Voir les citations »).
  - **Fiche entreprise** : tours numérotés (l'ordre est réel) dans une colonne, à droite (340 px) mon plan, mes exemples,
    « Bon à savoir », ressources officielles. Zone d'entraînement de chaque tour : mes exercices du tour, « Sur le modèle des
    tiens » (variantes privées), « Pour t'y préparer » (catalogue) — chaque groupe avec son étiquette d'origine
    (`.prep-badge` : « Inventés par Kairo » / « Inventés pour toi par l'IA de Kairo »), et « À savoir réexpliquer » (cases).
  - **Page catégorie** : « Ce qui est commun » dit chez combien de fiches c'est vérifié (étiquette `.lv` en ligne) ; dans
    « Entreprise par entreprise », un tour non officiel est souligné en pointillé ambre (`.prep-unoff`, légende sous la
    liste, « (non officiel) » pour les lecteurs d'écran) ; la période passe sous le nom sur téléphone.
  - **Mes exercices hors d'un tour** (entretien pas encore relié, entreprise sans fiche) : carte « Tes exercices chez … »
    sous les tours, avec leurs variantes ; jamais cachés faute de rattachement.
  - **Plan** : choses à travailler cochées par semaine (boîtes), rappel daté ; jamais de score ni de série à tenir.
  - **S'entraîner** sur un exercice inventé : même écran que pour mes exercices, l'étiquette d'origine sous le titre ; sur
    téléphone le fil d'Ariane se réduit à « Entretiens / l'exercice ».
- **Mon CV (refonte du 28/10, `styles/cv.css`, `docs/cv-ux/`)** : le CV en page A4 au centre — le composant `Paper` du CV adapté (papier blanc dans les deux thèmes, Times), sans en-tête — et, ≥ 1100 px, la Fiche à droite (440 px, collante) seulement quand une ligne est choisie (✕ / Échap ; rien de choisi : une carte d'une phrase et la liste « À relire ») ; sous 1100 px elle monte du bas (collante, 72 % de la hauteur). Un repère dans la marge seulement quand une ligne a quelque chose à dire (● à relire, ✓ prête `--paper-ok`, horloge en file, drapeau à voir `--paper-warn`), légendé au-dessus de la page. Une seule action en tête (« Proposer les fiches ») ; « Exporter » et « Remplacer le CV » en menus texte au-dessus du document (`MoreMenu`). Fiche en trois onglets `.seg` (Raconter · Questions · Pièges, compteur en pastille, point « à relire »), sections en filets, titres 13 / 600. Ce que l'IA propose porte un filet gauche `--accent-line` et le badge PROPOSITION ; un fait sans source vérifiée, le badge À CONFIRMER (ambre pointillé) et sa raison. Premier passage : une zone de dépôt (pointillés `--line-strong`, accent au survol d'un fichier). Diagramme Mermaid aux couleurs des tokens, sans ombre. Impression : la page s'ouvre en `?theme=light` (lien plein), sans toucher au thème choisi.
- **Mon CV adapté à une offre (refonte du 26/10, `styles/cv-jury.css`, `docs/cv-jury/`)** : vue scindée ≥ 1100 px — à gauche le CV
  en **page A4** à la mise en page du PDF (Times, rubriques en capitales soulignées, organisation en gras, dates à droite, puces ;
  seule police à empattement de l'app, parce que c'est l'aperçu du document), **toujours page blanche à texte noir comme le PDF, dans les deux
  thèmes** (jetons `--paper-*` de `tokens.css`, jamais redéfinis par le thème clair ; seul le chrome autour suit le thème —
  décision de Ben du 26/10), tailles en unités de conteneur avec un plancher de lecture (corps 13 px) ; à droite le panneau du jury,
  collant, qui défile en lui-même. Une ligne visée porte un **repère de marge** (nombre d'objections, couleur de la plus grave,
  pointillé = conflit, coche = tout décidé) ; ce qu'une décision a changé est surligné `--paper-changed` (le vert des ajouts
  du diff, sur blanc), la ligne survolée ou choisie depuis le panneau en `--paper-accent-soft` + anneau `--paper-accent-line` ;
  repères et focus en teintes `--paper-*` (≥ 5:1 sur la page, deux thèmes). Une ligne se choisit au clic
  ou au clavier (un seul arrêt de tabulation, ↑ / ↓, Entrée). Panneau : verdict d'une ligne par juge (jamais de score, un clic
  filtre), bacs en onglets soulignés, objections en rangées à filets (jamais de carte dans la carte), Correction en **diff mot à
  mot** (`del` barré sur `--danger` 11 %, `ins` sur `--ok` 18 %), conflit = options séparées par « ou » ; pied collant
  (progression `--ok`, « Générer le PDF »). Dans la DA « AIApply » : panneau, bandeaux et confirmation à rayon `--r-5`, segments en onglets soulignés, Outfit partout sauf l'aperçu (Times). Sous 1100 px : onglets soulignés **Jury · CV**, un panneau à la fois ; sous 640 px le
  panneau va bord à bord. Raccourcis d'une lettre (j / k / g / e / m) seulement quand le focus est dans la vue (WCAG 2.1.4).

## Motion

CSS uniquement, une courbe (`--ease` ease-out-quint) et une échelle : `--t-fast` 120 · `--t-med` 190 · `--t-page` 200 · `--t-enter` 220 ·
`--t-modal` 180 · `--t-stagger` 26 ms. Transition de page = crossfade + 6 px ; entrée de liste = fade + 4 px, décalage plafonné
à 8 items ; rangée triée = glissement latéral 160 ms ; modal = scale 0.98 → 1. Transform/opacity seulement (le flou du voile
est posé, pas animé). `prefers-reduced-motion` : tout passe en instantané.
`/admin` fait deux exceptions (finition 2, 14/12/2026, `docs/ADMIN.md` § Mouvement) : sous mouvement réduit, plus aucun déplacement mais
les fondus de couleur et d'opacité de `--t-fast` restent ; au repli de la barre, la colonne de contenu la suit en `transform` par
l'API Web Animations du navigateur (aucune bibliothèque), durée et courbe lues sur la transition CSS de la barre.
La respiration d'un squelette de l'admin (`.adm-sk`) est une boucle lente, `--adm-pulse` (1 200 ms, aller-retour), posée dans
`admin-shell.css` et non dans `tokens.css` : aucun autre écran n'a de boucle, l'échelle ci-dessus ne dit que des trajets.
Le Pipeline n'anime rien (28/10) : une ligne changée d'étape quitte la liste, la tuile change son compte ; la ligne glissée
s'estompe le temps du trajet. Exception, l'interrupteur (`components/ui/switch.tsx`, demande de Ben du 17/10) : ressort court `--ease-spring`
(période 220 ms, rebond 0,38 → ≈ 1 px de dépassement sur sa course de 14 px ; `--t-switch` 320 ms, la queue au-delà de 220 ms
est sous le pixel ; échantillonné par `scripts/design/spring.mjs`). La pastille glisse en `transform` et s'étire en LARGEUR
du côté où elle va (jamais `scaleX`, qui déformerait ses bouts ronds) : ses deux bords sont deux longueurs animées, le bord
arrière part `--t-switch-lag` (35 ms) après l'avant. À l'appui elle s'élargit de 5 px en `--t-press` (80 ms) ; relâcher hors
de l'étiquette annule. Mouvement réduit : bascule nette, ni étirement ni rebond. Labo : `docs/kanban/interrupteurs/labo.html`.

Fluidité (chantier du 24/11/2026, `docs/fluidite/RAPPORT.md`) — mêmes tokens, même courbe :
- **Appui** : un lien de la barre latérale, un filtre de l'Entraînement se pressent (`scale(0.98)`, `--t-press`) ; le lien de la
  barre s'allume dès l'appui et la page part au relâchement (WCAG 2.5.2 : relâché ailleurs ou glissé, rien ne part).
- **Navigation** : le squelette (`loading.tsx`) reste ; si la page tarde au-delà de `--t-progress-delay` (150 ms), un trait de
  2 px progresse en tête du contenu (`.nav-progress`, `scaleX`, `--t-progress`), se complète à l'arrivée et s'efface. La page qui
  remplace le squelette arrive en fondu (`--t-med`, opacité seule) ; une page arrivée prête n'a que la transition de page.
- **Contenu remplacé sur place** (autre filtre, autre tri) : fondu depuis 0,35 en `--t-med` (`.swap-in`), jamais depuis zéro,
  sans décalage ; la frappe dans une recherche ne rejoue rien.
- **Barre latérale repliée / dépliée au clic** : chaque élément glisse de son ancienne place à la nouvelle (FLIP : le JS mesure, le
  mouvement est une animation CSS de `translate`, `--t-med`) ; au raccourci clavier, d'un coup.
- **Plis** (`components/ui/fold.tsx`) : la hauteur glisse de rien au contenu par `grid-template-rows` (0fr → 1fr, `--t-med`),
  la seule propriété de mise en page animée de l'app — la suite de la page suit au lieu de sauter. Le contenu n'est monté
  qu'ouvert, reste affiché le temps de se refermer, et il est là sans attente (lu dès que le pli est visé, vues récentes de
  l'Inbox gardées une minute). Ouvert au premier rendu : rien ne bouge. Les `<details>` natifs restants ne s'animent pas
  (passer par `Fold`). Le Pipeline n'en a pas (il n'anime rien) : son pli « À envoyer » s'ouvre d'un coup.
- **Cache des écrans** : un écran vu ou préchargé reste 30 s dans le navigateur (`staleTimes`) ; un lien de navigation (`<nav>`)
  visé 80 ms ou focalisé, et tout lien interne pressé, lit son écran complet. Toute écriture du compte vide ce cache
  sur-le-champ (`lib/screen-cache.ts`, branché par le layout racine), et le retour sur l'onglet aussi (écritures faites
  ailleurs : extension, autre onglet, MCP). Une lecture au montage passe par `read()` (`/lecture/*`), jamais par une action
  serveur : une action est prise pour une écriture et vide le cache (garde : `lib/__tests__/read-registry-usage.test.mts`). Un lien qui change l'adresse sur place porte
  `data-in-place` (ni préchargement, ni trait de navigation).

## Interdits

Gradients décoratifs (le seul dégradé est la tuile d'initiales, deux arrêts de la même teinte), glow néon, ombres au survol ou en
décoration, flou de fond décoratif (la topbar est opaque : rien ne défile dessous), valeurs de couleur / rayon / z-index en dur
hors tokens (y compris en classes Tailwind arbitraires), texte informatif < 11 px, `display:none` sur un libellé de contrôle,
placeholder sans `aria-label`, spinners quand l'optimistic UI suffit, images / favicons distants (logos = initiales CSS).

## UX writing — glossaire (un mot par objet)

- **signal** : une offre pas encore triée (Inbox, bloc « À trier » d'Aujourd'hui, toasts « Signal ignoré », raccourcis j/k).
- **offre** : l'objet en général (Réglages « Exclut des offres », compteurs, ⌘K « Offres », fiche « Fiche de l'offre »).
- **annonce** : la page d'origine (bouton « Annonce », lien du titre « Ouvrir l'annonce »).
- **candidature** : une ligne du Pipeline (« candidatures actives », « Ajouter une candidature dans Wishlist »).
- « opportunité » ne vit plus que dans le code (`Opportunity`, table `opportunity`).
- **contact** : une personne du Réseau (jamais « relation », jamais « lead »).
- **organisation** : là où un contact travaille, étudie ou est membre (côté offre, on dit « entreprise » ; « Lier à une
  organisation » relie les deux par un alias explicite).
- **question** (banque, 27/10) : un exercice d'un test OU une question posée en entretien, telle que la banque la montre ;
  **compétence** : ce qu'une question travaille (SQL, Probabilités…), proposée par une règle ou posée par la personne ;
  **réviser** : marquer où l'on en est (à revoir · en cours · maîtrisée) ; **réponse modèle** : ce que la personne
  répondrait aujourd'hui, écrit par elle.
- **entretien** : un entretien OU un test passé (test en ligne, entretien technique, superday…) ; **exercice** : une question
  d'un entretien ; **capture** : une image gardée ; **réponse** : le code rendu ; **essai** : un passage enregistré dans
  « S'entraîner » ; **mes tests** : les tests Python que la personne écrit (`docs/entretiens/COPY.md`).
- **échéance** : ce que la personne doit faire, ou à quoi elle doit être, et quand (entretien, test en ligne, date
  limite, relance qu'elle a programmée) — page Échéances, blocs d'Aujourd'hui ; jamais « deadline » à l'écran.
  **bilan** : le texte libre qu'elle colle pour les mettre à jour (« Coller un bilan ») ; Kairo en montre la
  lecture, à valider, avant d'écrire (glossaire complet : `CONTEXT.md`).
- **chemin** : la suite de liens prouvés de toi à une personne liée à une entreprise (« 1er degré » : tu la
  connais) ; **carnet** : les personnes importées de tes exports (LinkedIn, contacts), hors Réseau ; **ton
  parcours** : ce que tu as dit de toi (écoles, employeurs, groupes, villes) ; **affinité** : ce qu'une personne
  partage avec ton parcours. Glossaire complet : `CONTEXT.md`.
- **rappel** : une chose à faire pour un contact (anniversaire, relance, événement) ; **rencontre** : ce que la Capture
  enregistre (« Noter une rencontre ») ; **dernier échange** : la date du dernier contact réel (une simple note ne la bouge pas).
Motion : le stagger d'entrée des listes ne joue qu'au premier montage d'une page (`useEntrance`), jamais au changement d'espace ou de filtre.

## Mon CV, refonte du 02/11/2026 (brief cv-v3)

- **Le jury en tête de /cv** (`components/cv/jury-block.tsx`) : une carte (pas de héros) — titre « Le jury », deux phrases,
  les trois juges et leur rôle (une ligne sur téléphone), UNE action principale « Passer mon CV au crible du jury »
  (« Reprendre le jury » quand il existe) et « Adapter à une offre » (sélecteur en `<dialog>` natif : recherche,
  Wishlist / Pipeline / catalogue, ↑ ↓ Entrée Échap). Dessous, l'état du dernier Crible et ses verdicts, puis « Tes CV adaptés ».
- **Le panneau d'une ligne** (`components/cv/line-chat.tsx`) remplace les trois onglets : la Fiche en rubriques en haut
  (étiquettes en casse normale, éléments en texte courant, « À confirmer » en badge, sources dans un `<details>`,
  Modifier / Retirer au survol et au focus, toujours visibles au doigt ; stack en puces), la Discussion dessous (fil
  `role="log"`, Kairo sur fond de carte, la personne sur `--accent-soft`, un Matériau au bord pointillé), la saisie
  collante en bas du panneau (Entrée envoie, Maj + Entrée, micro `aria-pressed`, consentement en `alertdialog` avant
  la première dictée en ligne). Sous 1100 px, le panneau monte du bas comme avant.
- **La page du jury** (`/cv/jury` et `/cv/offre/<offre>`, un seul composant) : verdict rédigé de chaque juge en texte
  courant précédé d'une pastille de gravité ; objections rangées « Par juge » par défaut (puis Gravité, Ordre du CV) ;
  « Ordre de bataille » numéroté (vraie séquence) puis « Ce que je veux en plus » ; Crible : « Appliquer à mon CV de
  base » à la place du PDF, confirmation en ligne, « Annuler l'application ».
- **Gravités** : jetons `--sev-blocking` (rouge = `--danger`), `--sev-important` (orange), `--sev-minor` (jaune), deux
  thèmes (`tokens.css`) — la couleur double le mot, jamais seule.
