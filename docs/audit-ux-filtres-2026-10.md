# Audit UX — la barre de filtres de l'Inbox (13/10/2026)

Demande de Ben (13/10, `docs/archive/prompts/PROMPT-UX-FILTRES-INBOX.md`) : « trop le bordel » en tête de l'Inbox — trois étages
(chapeau, 7 pastilles de score, 7 menus et bascules) avant le premier signal. Audit avec les skills, corrections
objectives appliquées tout de suite (branche `ux-filtres`), directions de goût dans un labo
(`~/Projects/_labo/kairo-filtres/lab/filtres.html`, servi sur http://127.0.0.1:8826/lab/filtres.html).
Captures et mesures : `docs/audit-ux-filtres/{avant,apres,labo}/` (Chrome headless, 1440 × 820 et 390 × 844 tactile,
compteurs réels de la capture de Ben posés sur la copie en fixtures). Copie du rapport dans le vault :
`projet/Kairo/Audit UX filtres (2026-10).md`.

## 1. Ce que la barre fait aujourd'hui (avant)

| Étage | Contenu | Nature |
|---|---|---|
| Chapeau | « **10 467** signaux pertinents · **569** nouveaux depuis ton dernier passage » | compteurs |
| Pastilles | Excellent `90+` 7 · Très bon `80-89` 90 · Bon `70-79` 448 · Moyen `60-69` 487 · Faible `1-59` 9 435 ‖ Écartées par les règles `0` 1 284 · Non notées `—` 1 537 | **filtres** (score) + **corbeilles** |
| Barre | Tri ▾ · Grouper ▾ · Type ▾ · Source ▾ · Échéance ▾ · Nouveaux 569 · Avec un contact 22 · « 2 821 mis de côté » | **affichage** (2) + **filtres** (5) + corbeille |

Constat central, que le brief n'avait pas : **avec le tri par défaut (Score), la liste est déjà groupée par palier**
(`effectiveGroup` → `tier`) : les en-têtes collants « Excellent 90+ 7 », « Très bon 80-89 90 »… disent exactement la même
chose que la rangée de pastilles, avec le même compteur, et ils se replient (« Faible » est replié par défaut,
`DEFAULT_COLLAPSED`). La rangée de pastilles **double** une structure que la page a déjà.

Autres constats (vérifiés sur le code et le rendu) :
- 14 contrôles avant la première ligne, tous du même habillage (`.tier` et `.filter` : 30 px, `bg-panel`, `line`, 12-12,5 px) ;
  rien ne dit lequel est un filtre, un affichage ou une corbeille.
- La plage (`90+`, `80-89`) en mono dans chaque pastille double le libellé ; pour les corbeilles elle est fausse à l'œil :
  « Écartées par les règles **0** 1 284 » se lit comme deux compteurs.
- « 10 467 signaux pertinents » : chiffre de volume (Ben n'en veut pas) et faux à l'œil — 9 435 de ces « pertinents » sont
  « faibles ». « Faible 9 435 » écrase la rangée et n'est jamais une action.
- Trois mots pour une même action : « Tous les pertinents » (pastilles), « Tout remettre » (sous la liste), « Effacer les
  filtres » (Réseau). Et aucun « tout effacer » dans la barre elle-même ; « Tout remettre » s'affichait même sans filtre actif
  (la ligne « Mis de côté » existe toujours à cause des corbeilles).
- « 2 821 mis de côté » n'était qu'un `span` avec un `title` : invisible au clavier et au doigt.
- Pastille non cochée quand une autre l'est : `opacity: 0.5` → libellé à **3,2:1** (mesuré), sous les 4,5:1 de la règle du
  design system.
- Nom accessible des menus « Filtre Tri : Score » : Tri et Grouper ne sont pas des filtres ; chevrons et coches SVG sans
  `aria-hidden`.
- À 390 px : 244 px de pastilles + 200 px de barre → **634 px** entre le haut de la page et le premier signal (le dock
  d'espaces occupe le bas).

## 2. Constats par skill

**impeccable (critique, registre product, /40 Nielsen)** — avant **31** : visibilité 4 · monde réel **2** (« pertinents »,
« 0 1 284 ») · contrôle 3 (pas de tout effacer) · cohérence **3** (trois mots pour effacer, Réseau différent) · prévention 4 ·
reconnaissance 3 (plages doublées, 14 contrôles égaux) · flexibilité 4 (menus au clavier, j/k) · **minimalisme 1** (trois
étages, pastilles qui doublent les en-têtes) · récupération 4 · aide 3. Après corrections objectives : **36** (monde réel 4,
contrôle 4, cohérence 4, reconnaissance 4, minimalisme 2). Avec la piste C du labo : ~39 (minimalisme 4). Détecteur
déterministe : 0 finding sur `inbox-feed.tsx`, `globals.css`, `contacts-page.tsx`.

**styleseed-design-review (/100)** — avant **82 (B)** : cohérence 17 (trois vocabulaires de réinitialisation) · couleur 12
(contraste 3,2:1 des pastilles estompées) · hiérarchie 11 (14 contrôles, même taille, même poids, pas de primaire) · layout 10
(deux rangées du même type de contrôle l'une sous l'autre) · états 12 · écriture 8 (« signaux pertinents ») · mouvement 12.
Après : **93 (A)** — restent hiérarchie 11 et layout 10, qui dépendent de la direction choisie.

**web-design-guidelines** (fichier:ligne, état d'avant) :
- `inbox-feed.tsx:380` — compteur de volume dans le chapeau, trompeur → corrigé.
- `inbox-feed.tsx:454` — `span` + `title` non atteignable au clavier → lien `#mis-de-cote`.
- `inbox-feed.tsx:603` — plage qui double le libellé, « 0 » / « — » sur les corbeilles → retirée (lecteur d'écran + info-bulle).
- `inbox-feed.tsx:753`, `760` — `aria-label` « Filtre Tri : Score » (Tri n'est pas un filtre ; libellé visible non contenu) → « Tri : Score ».
- `inbox-feed.tsx:757`, `770` — SVG décoratifs sans `aria-hidden` → ajouté.
- `inbox-feed.tsx:551` — « Tout remettre » affiché sans filtre actif → conditionné.
- `globals.css:634` — `opacity: 0.5` pour estomper → couleur (`ink-3`).
- Non corrigé : les filtres ne sont pas dans l'URL (seul `?reseau=1` l'est) ; Linear enregistre les préférences par vue —
  à décider avec la direction.

**accessibility-review (WCAG 2.1 AA)** :

| # | Problème | Critère | Gravité | État |
|---|---|---|---|---|
| 1 | Pastille estompée 3,2:1 (libellé), 4,7:1 (compteur) | 1.4.3 | 🔴 | corrigé : 6,3:1 mesuré |
| 2 | « mis de côté » = `title` seul, ni focus ni activation | 2.1.1, 4.1.2 | 🟡 | corrigé : lien vers la ligne « Mis de côté » |
| 3 | Nom accessible ≠ libellé visible (« Filtre Tri : Score ») | 2.5.3 | 🟡 | corrigé |
| 4 | Chevrons / coches SVG lus par certains lecteurs | 1.1.1 | 🟢 | corrigé |
| 5 | 14 arrêts de tabulation avant la liste | 2.4.3 (usage) | 🟡 | labo : 4 à 7 selon la piste |
| 6 | Cibles 30 px souris (≥ 24 ✓), 44 px tactile ✓ ; anneau de focus global ✓ ; menus ↑/↓/Échap ✓ | 2.5.8, 2.4.7, 2.1.1 | — | ✓ |

**ux-copy** — « signaux pertinents » → le chapeau ne dit plus que « **569** nouveaux depuis ton dernier passage » (ou
« Rien de nouveau depuis ton dernier passage ») ; « Tous les pertinents » / « Tout remettre » → **« Effacer les filtres »**
(le mot du Réseau) ; plages hors des pastilles ; info-bulle « Ne voir que Excellent (90+), cumulable ». Reste au labo : ce
que dit le chapeau (décision 2) et le badge de la sidebar (décision 3).

**no-slop-ui / design-taste** — pas de verre, de dégradé, d'eyebrow ; le tell est le *pill overload* : sept pastilles identiques
en rangée, puis sept boutons identiques. Linear sépare Filtrer et Afficher ; Superhuman met 3-4 couloirs permanents.

**emil-design-eng** :

| Avant | Après | Pourquoi |
| --- | --- | --- |
| `.tier.dim { opacity: .5 }` | `.tier.dim { color: var(--ink-3) }` (+ compteur, point) | l'opacité casse le contraste ; la couleur garde 4,5:1 |
| « mis de côté » en `span` | `<a href="#mis-de-cote">` souligné pointillé | une information qui mène quelque part est un lien |
| menus sans animation | inchangé | ouverts des dizaines de fois par jour : aucune animation, c'est juste |
| pas de `:active` sur `.filter` / `.tier` | non ajouté | retour d'appui `scale(.97)` à poser avec la direction choisie |

**design-system** — tokens respectés (0 valeur en dur ajoutée). Deux implémentations du même menu : `FilterDropdown`
(`inbox-feed.tsx`) et `DropMenu` (`reseau/ui.tsx`) — à fusionner avec la direction choisie. La classe `.tiers-reset` sert
maintenant de « réinitialiser » générique dans deux écrans : à renommer (`.bar-reset`) au même moment.

**responsive-design** — 390 px : 634 px avant le premier signal (identique avant / après : les plages étaient déjà
masquées ≤ 860 px). Pistes du labo mesurées sur le rendu (labo, sans émulation tactile, où l'actuel est à 482 px) : A 266 px, B 280 px, C 224 px. Aucun débordement horizontal
dans les trois ; cibles 44 px en tactile.

## 3. Mesures

| Mesure (rendu réel) | Avant | Après corrections | Labo A / B / C |
|---|---|---|---|
| Contrôles avant la première ligne (1440) | 14 | 14 | 7 / 6 (dont la croix du chip) / **4** |
| Hauteur chapeau + pastilles + barre (1440) | 65 + 66 + 30 | 65 + 30 + 30 (plages retirées : une ligne) | — |
| Premier signal depuis le haut (1440) | 271 px | 235 px | 239 / 227 / **197** |
| Premier signal depuis le haut (390, tactile : cibles 44 px) | 634 px | 634 px | — |
| Premier signal depuis le haut (390, labo sans émulation tactile) | 482 px | 482 px | 266 / 280 / **224** |
| Contraste du libellé estompé | 3,18:1 | 6,32:1 | — |
| Erreurs console | 0 | 0 | 0 (labo vérifié, 24 rendus) |
| Détecteur impeccable | 0 | 0 | — |

## 4. Corrections objectives appliquées (branche `ux-filtres`)

`app/src/components/inbox/inbox-feed.tsx`, `app/src/app/globals.css` — tsc, eslint, 687 tests, build : verts.
1. Chapeau sans total du catalogue : « **569** nouveaux depuis ton dernier passage » / « Rien de nouveau… ».
2. Plages de score hors des pastilles (lecteur d'écran et info-bulle seulement) ; les corbeilles n'en ont plus.
3. Pastille estompée par la couleur, plus par l'opacité (6,3:1).
4. « **Effacer les filtres** » dans la barre dès qu'un filtre est actif (un seul mot, celui du Réseau) ; sous la liste, le
   même bouton, seulement si un filtre est actif ; « Tous les pertinents » retiré (chaque pastille se décoche).
5. « N mis de côté » = lien vers la ligne « Mis de côté » (`#mis-de-cote`).
6. Noms accessibles « Tri : Score », « Grouper : Selon le tri » ; SVG décoratifs cachés ; `type="button"` partout.

Non appliqué, parce que c'est du goût : le nombre et la nature des contrôles (labo).

## 5. Les mêmes barres ailleurs

- **Réseau** (`contacts-page.tsx`) : déjà une ligne — recherche · Organisation ▾ · Tag ▾ · Tri ▾ · « N affichés » · « Effacer les
  filtres ». C'est le modèle B du labo, déjà en place. Seul écart : la rangée de groupes (`.tiers.r-groups`) au-dessus, qui est
  un vrai sélecteur (un groupe = un couloir), pas un doublon. Rien à changer.
- **Pipeline** (`board.tsx`) : pas de barre de filtres ; en-tête « N candidatures actives — Stages · N sans action depuis 7 j+ ».
  Rien à changer.
- **Aujourd'hui** (`today.tsx:240`) : le chapeau dit « … **10 467 signaux** à trier dans Stages » — le même chiffre de volume,
  et le bloc « À trier » le répète en compteur. Même défaut, pas touché (hors périmètre) : **à décider avec la décision 2 du
  labo** (si le chapeau de l'Inbox ne dit plus le total, Aujourd'hui ne devrait plus le dire non plus).
- **Sidebar** : le badge « Inbox » compte les signaux pertinents (10 467) — décision 3 du labo.

## 6. Le labo (Ben choisit, on applique ensuite)

`lab/filtres.html` — copie figée de la vraie Inbox APRÈS les corrections objectives, compteurs réels, « Actuel » en premier,
ordinateur / mobile, choix cumulatifs, export Markdown. Vérifié : 0 erreur console, 24 rendus, aucune option sans effet,
aucun débordement.

| # | Décision | Options | Contrôles avant la 1ʳᵉ ligne | Clavier |
|---|---|---|---|---|
| 1 | La barre | **A Couloirs** (Superhuman) : À regarder 80+ · Peut-être 60-79 · Le reste, puis Filtrer ▾ · Affichage ▾ · Nouveaux, corbeilles dans « Mis de côté » ▾ | 7 | ←/→ entre couloirs, Tab 4 arrêts |
| | | **B Une ligne** (Linear) : Filtrer ▾ · Affichage ▾ · recherche ; le score est un filtre (défaut 70+) montré en chip retirable + « Tout effacer » ; corbeilles dans le filtre Score | 6 | Tab 3 arrêts, `/` = recherche |
| | | **C Les en-têtes sont les couloirs** (reco) : plus de pastilles — les en-têtes collants (compteur, repli) font le travail ; Filtrer ▾ · Affichage ▾ · Nouveaux · « Mis de côté » ▾. Zéro SQL. | **4** | j/k, Tab sur les en-têtes, Entrée |
| 2 | Le chapeau | A « 569 nouveaux · 97 notés 80+ » · B rien · C « 569 nouveaux … — le meilleur est en tête » | | |
| 3 | Badge Inbox (sidebar) | A les nouveaux (569) · B les 80+ (97) · C aucun badge | | |

Recommandation : **C**, puis « 3 couloirs au lieu de 5 » en suite (demande une migration de la vue `inbox_view`).
Si A ou B : la recherche de B est une fonction nouvelle (champ texte dans la requête serveur) ; les couloirs de A remplacent
le groupement par palier (les en-têtes deviendraient redondants à leur tour).

## 6 bis. Décisions de Ben (13/10, 23 h 50) et ce qui est appliqué

| Décision | Choix | Appliqué |
|---|---|---|
| 1 La barre | **B — une ligne (Linear)** | « Filtrer » (sections Score, Type, Source, Échéance, Et aussi : Nouveaux, Avec un contact ; compteur par option de score) · « Affichage » (Tri, Grouper) · « N affichés · N mis de côté » ; filtres actifs en chips retirables sous la barre + « Effacer les filtres ». Le score est un filtre : seuil 90+ / 80+ / **70+ (défaut)** / 60+, toutes les notées, écartées, non notées — jamais cumulés (`lib/inbox.ts` : `SCORE_FILTER_OPTIONS`, `tiersOfScoreFilter`, 5 tests). **Sans la recherche** : un champ texte dans l'Inbox demande une colonne de requête dans la RPC `inbox_view` (migration) — prochaine étape, pas ce soir. |
| 2 Le chapeau | garder l'actuel | « N nouveaux depuis ton dernier passage » |
| 3 Le badge Inbox | **C — aucun badge** | `sidebar.tsx` : le compteur de l'Inbox est retiré (Pipeline et Réseau gardent le leur) |

Trouvé en vérifiant au clavier, corrigé : Entrée sur un bouton de la page (filtre, chip, menu) ouvrait la fiche du signal
sélectionné au lieu d'activer le bouton (raccourci global `Enter`) ; à l'ouverture d'un menu, le focus allait au premier
item et non à l'option courante (`"button.on, button"` rend le premier dans l'ordre du DOM — même correction dans le menu du Réseau).

Mesures après B (rendu réel, compteurs réels) : **3 contrôles** dans la barre + 2 dans la rangée de chips (croix, « Effacer
les filtres ») = 5 arrêts de tabulation avant la liste (14 avant) ; premier signal à **227 px** à 1440 (271 avant) et à
**280 px** à 390 en tactile (634 avant) ; aucun débordement ; 0 erreur console ; menu `role="menu"`, 5 sections `role="group"`,
19 `menuitemradio`, 2 `menuitemcheckbox`, Échap rend le focus au bouton, la croix d'un chip retire le filtre au clavier.
Captures : `docs/audit-ux-filtres/apres-b/` (1440, 390, menus Filtrer et Affichage ouverts).

Non touché, à décider : le chapeau d'Aujourd'hui dit toujours « 10 467 signaux à trier » (§ 5) ; les filtres dans l'URL.

## 7. À décider par Ben

~~1. La direction ; 2. le chapeau ; 3. le badge~~ (tranchés le 13/10 : B, actuel, aucun badge — § 6 bis).
4. Aujourd'hui : garder « 10 467 signaux à trier » ou aligner sur l'Inbox ; 5. les filtres dans l'URL (partage, retour arrière)
ou les préférences par vue façon Linear ; 6. la recherche dans la barre (migration de `inbox_view`).

## 8. Skills utilisées

impeccable (critique product + audit, détecteur), styleseed-design-review (barème), web-design-guidelines (règles Vercel,
fichier:ligne), accessibility-review (WCAG), ux-copy (chapeau, « Effacer les filtres », info-bulles), no-slop-ui et
design-taste (pill overload), emil-design-eng (tableau avant/après, animation des menus), design-system (tokens, doublon de
menu), responsive-design (390, cibles, débordement), labo-ux (format du labo). Écartées : frontend-design / hallmark (rien
de nouveau à dessiner avant le choix), review-animations (sur demande de Ben seulement), prelaunch (lancée séparément avant
le déploiement des corrections).
