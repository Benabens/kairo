# Perf — axe interactions, rendu et motion (27/11/2026)

Branche `perf-interactions`. Brief commun : `~/.cowork-bridge/PROMPT-PERF-COMMUN.md`. **Aucune migration**, aucun
changement de produit ni de données. Sessions sœurs : `kperf-donnees` (#200) et `kperf-chargement` (#201), toutes deux fusionnées ;
cette branche est rebasée dessus.

## En bref

Les gestes de l'app tenaient déjà sous 100 ms sur ce Mac, même avec le processeur ralenti ×4. Le plus lourd était
l'ouverture d'une fiche depuis l'Inbox : 76 ms au calme, 110 ms quand la machine était chargée. Le défaut réel était
ailleurs : **chaque geste redessinait les listes longues en entier**. Cent vingt lignes d'Inbox à chaque pression de
j/k, à chaque ouverture de fiche, à chaque frappe dans ⌘K. Les 400 contacts du Réseau à chaque lettre tapée. Toutes
les lignes du tableau des Entreprises et du Pipeline à chaque tri. Le coût grandit avec le compte, et c'est lui qui
fait passer un geste au-dessus de 100 ms sur une machine plus lente. Après la correction, une ligne ne se redessine
que si elle change. Composants rendus par scénario : Inbox j/k 7 290 → 918, Entreprises 5 764 → 977, tri du Pipeline
1 848 → 182, frappe dans le Réseau 55 → 13 ms de calcul à ×4.

## Problèmes, par gravité ressentie

| # | Écran | Symptôme | Cause prouvée | Correction | Avant → après |
|---|---|---|---|---|---|
| 1 | Réseau | La frappe dans la recherche et chaque filtre recalculent et redessinent les 400 contacts, lettre par lettre | `ContactRow` non mémoïsée, avec une flèche neuve à chaque rendu (`onOpen={() => …}`) ; filtre synchrone à chaque frappe (`contacts-page.tsx`) | `memo` avec comparateur, `openRow` en `useCallback`, filtre sur `useDeferredValue(query)` : la frappe s'affiche d'abord, la liste suit | ×4 : **55 → 13 ms** ; ×1 : 37 → 13 ms ; rendus 2 964 → 1 560 (`li.feed-row` 1 443 → 723 : il reste ceux que les filtres montent ou démontent) |
| 2 | Inbox | j/k, ouvrir ou fermer une fiche, replier la barre, taper dans ⌘K : les 120 lignes de la fenêtre se redessinent à chaque fois | Le store renvoie tout l'état (`useAppState`) ; toute écriture re-rend `InboxFeed`, et `FeedRow` (non mémoïsée) reçoit cinq flèches neuves par ligne et par rendu (`inbox-feed.tsx`) | `FeedRow` en `memo` (comparateur champ par champ, marque comparée par valeur) ; gestes regroupés dans un objet stable `rowActions` (`useMemo` + la dernière `triage` lue au moment du geste) ; jour de référence passé en prop pour que « dans 3 j » change bien à minuit | j/k : ×4 **14 → 8 ms**, rendus **7 290 → 918** (`feed-row` 1 200 → 138) ; fiche : ×4 **76 → 65 ms**, rendus 4 828 → 1 245 ; ⌘K frappe : rendus 2 368 → 1 432 |
| 3 | Entreprises | Trier ou taper dans la recherche redessine toutes les lignes et synthèses du tableau | `Row` et `SummaryRow` de `book-table.tsx` non mémoïsées, contexte `ctx` recréé à chaque rendu | Lignes en `memo` ; `ctx` en `useMemo` ; entreprise comparée champ par champ (`buildBook` rend un objet neuf même inchangé) | ×4 **46 → 38 ms** ; rendus **5 764 → 977** (`tr.ent-row` 1 210 → 139) |
| 4 | Pipeline | Trier, ouvrir une fiche ou survoler une étape pendant un glisser redessine toute la liste de l'étape | Mêmes lignes que les Entreprises ; `stepCell` et `rowProps` passés au tableau recréés à chaque rendu de `Funnel` (`funnel.tsx`), et `setOver` déclenché à chaque tuile survolée pendant un glisser | `stepCell` et `rowProps` en `useCallback` sur ce qu'ils montrent (candidatures, étapes, expirations, courrier trouvé, glisser en cours), gestes lus au moment du clic ; la ligne recompare l'entreprise entière quand la colonne Étape la lit | tri : rendus **1 848 → 182**, ×4 22 → 21 ms ; fiche : ×4 **51 → 44 ms**, rendus 1 647 → 725 ; glisser : rendus 2 043 → 1 595 |
| 5 | Courrier | Toute écriture du store redessine chaque e-mail du journal | Chaque `MailItem` appelait `useAppState()` et parcourait toutes les candidatures (`Object.values(...).find`) | L'entreprise est calculée une fois par la liste (`Map` des candidatures) ; `MailItem` en `memo`, `pick` stable | **Non mesuré** : le banc n'a pas de courrier. Même classe que 1-4, garde de test commune |
| 6 | Survols (lien « bloc », lien fort) | Au doigt, la flèche reste décalée de 2 px après un tap (survol collé) | `.block-link:hover svg` et `.r-strong:hover svg { transform }` hors `@media (hover: hover)` (`globals.css`) | Règles déplacées sous `@media (hover: hover) and (pointer: fine)`, comme les autres survols du fichier | Plus aucun survol qui bouge hors pointeur fin (garde CSS) |
| 7 | Palette ⌘K sur une fiche | ⌘K par-dessus une fiche ouverte : la palette s'affiche mais ne reçoit pas la saisie ; Échap ferme la fiche et laisse la palette ouverte. Hors fiche, Échap laisse le focus sur \`<body>\` | Le piège à focus de la fiche (\`use-modal-accessibility.ts\`, \`focusin\`) reprenait le focus à la palette, pourtant posée au-dessus (\`--z-cmdk\` > \`--z-modal\`) ; cmdk ne marque pas Échap comme traité ; la palette (démontée fermée depuis #201) ne rendait pas le focus | Le piège ignore la couche \`.cmdk\` ; Échap de la palette fait \`preventDefault\` (la fiche ignore une touche traitée) ; la palette retient l'élément qui l'a ouverte et le refocalise en se fermant, sauf si l'action a posé le focus ailleurs | Vérifié dans Chromium (build de prod) : focus dans la palette ✓, Échap ferme la palette seule ✓, la fiche reste ouverte ✓, le focus revient au bouton de la fiche ✓, un second Échap ferme la fiche ✓ ; hors fiche, le focus revient à la ligne de l'Inbox ✓ |

Les causes 1 à 5 sont prouvées par le compteur de rendus : les noms et les nombres sont dans les JSON
`*-renders.json`, champ `topNames`. Le temps de calcul n'en est que la conséquence. Sur ce Mac, il reste sous 100 ms
même avant la correction. Les gestes 1 à 4 grandissent avec le compte, et sur une machine plus lente l'écart compte.
Lors d'un premier tour, la machine était chargée par d'autres sessions : la fiche Inbox y montait à 110 ms, le Réseau
et les Entreprises à 82 et 81 ms.

## Toutes les mesures

Calcul du fil principal pour le geste le plus lourd (médiane de 3 passes, en ms). Rendus = composants rendus pendant le
scénario (1 passe). Avant et après ont été joués **coup sur coup**, même build de base, même machine, même charge
(13:00 le 27/11). CLS = 0 partout.

| Scénario | ×4 avant → après | ×1 avant → après | Rendus avant → après |
|---|---|---|---|
| ⌘K : ouvrir, taper « jane », fermer | 18 → **15** | 9 → 10 | 2368 → **1432** |
| ⌘K : naviguer ↓×6 dans les résultats | 3 → **6** | 5 → 6 | 62 → **62** |
| Barre latérale : replier puis déplier | 37 → **39** | 25 → 22 | 733 → **733** |
| Menu du compte : ouvrir, thème clair, thème sombre, fermer | 35 → **34** | 26 → 27 | 1028 → **1028** |
| Inbox : ouvrir une fiche, la fermer (Échap) | 76 → **65** | 35 → 33 | 4828 → **1245** |
| Inbox : j ×6 puis k ×3 | 14 → **8** | 16 → 10 | 7290 → **918** |
| Inbox : replier / déplier un groupe | 60 → **59** | 30 → 28 | 4521 → **2373** |
| Inbox : changer de tri / filtre | 11 → **16** | 9 → 7 | 731 → **731** |
| Pipeline : parcourir les 6 onglets | 37 → **35** | 22 → 20 | 2016 → **2016** |
| Pipeline : trier par chaque colonne | 22 → **21** | 16 → 16 | 1848 → **182** |
| Pipeline : ouvrir une fiche, la fermer | 51 → **44** | 22 → 21 | 1647 → **725** |
| Pipeline : glisser une ligne sur une autre étape puis la ramener (écrit) | 32 → **33** | 24 → 24 | 2043 → **1595** |
| Entreprises : trier, taper dans la recherche | 46 → **38** | 30 → 25 | 5764 → **977** |
| Entraînement : 4 catégories puis recherche | 17 → **19** | 15 → 10 | 1118 → **1118** |
| Entretiens : onglets | 9 → **10** | 7 → 5 | 855 → **855** |
| Leviers : déplier un levier | 7 → **7** | 6 → 6 | 22 → **22** |
| Réseau : filtres et recherche | 55 → **13** | 37 → 13 | 2964 → **1560** |
| Aujourd'hui : ouvrir une fiche, la fermer | 34 → **38** | 17 → 18 | 883 → **883** |
| Échéances : afficher puis masquer les passées | 39 → **40** | 22 → 23 | 977 → **977** |
| Réglages : parcourir les onglets | 25 → **24** | 22 → 21 | 362 → **360** |
| Réglages : taper dans un champ du profil | 4 → **4** | 4 → 5 | 10 → **10** |
| Réglages : cocher / décocher 4 cibles | 15 → **12** | 11 → 12 | 970 → **970** |

Lecture :
- **Barre latérale, menu du compte, thème, onglets du Pipeline, Aujourd'hui, Échéances** : rendus identiques avant et
  après. Ces écrans ne sont pas touchés, et leurs écarts de temps (±5 ms) sont le bruit de la machine.
- **Les 120 `feed-row` qui restent** dans les scénarios Inbox, comme la barre latérale ou le thème, viennent de
  l'entrée en cascade (`useEntrance(700)`) : elle bascule une fois, 700 ms après l'arrivée sur la page, et le
  scénario démarre dans cette fenêtre. Preuve : le scénario « ⌘K ↓×6 » attend plus longtemps avant de mesurer, et il
  ne compte aucune `feed-row`.
- **Replier / déplier un groupe** monte et démonte ses lignes : c'est voulu. Les rendus baissent quand même
  (4 521 → 2 373) parce que les autres groupes ne bougent plus.

## Protocole

- **Build de production** (`next build --turbopack` puis `next start`), jamais `next dev`, sur le banc local
  `scripts/perf/fluidite-bench.sh` décalé sur ses propres ports (app 3141, pg 54497, rest 54500, PostgREST 54501,
  passerelle 54502, socket `/tmp/kairo-pi-sock`) : aucune autre session touchée.
- **Gros compte local** (`scripts/perf/interactions-volume.sql`, jamais la prod) : 2 400 offres notées (l'Inbox les
  montre par fenêtres de 120), 160 candidatures sur toutes les étapes, 400 contacts, 240 échéances dont 160 passées.
  Les volumes réels n'ont pas été lus : la requête de comptage sur la prod a été refusée par le garde-fou de la session,
  et n'a pas été retentée. Ces volumes sont choisis au-dessus d'un compte actif.
- **Un seul Chromium headless**, 22 scénarios (`scripts/perf/interactions-scenarios.mjs`) joués à la souris et au
  clavier, 3 passes, médiane. Processeur normal (×1) et ralenti ×4 (CDP, un portable ordinaire).
- **Mesure retenue** : le temps de calcul du fil principal pour le geste le plus lourd du scénario, c'est-à-dire la
  tâche qui traite l'événement plus la frame qui suit (style, mise en page, peinture), lue dans une trace CDP. L'INP
  d'Event Timing est relevé à côté mais pas retenu : en headless, son délai de présentation vaut 16 à 150 ms même sur
  une page vide. C'est du bruit de la machine, pas de la page.
- **Rendus React** : un faux `__REACT_DEVTOOLS_GLOBAL_HOOK__` compte, à chaque commit, les composants dont la fonction
  a tourné (drapeau `PerformedWork`). Deux corrections ont été faites en cours de route, et les deux colonnes
  « rendus » ci-dessous sont mesurées avec le compteur final. Première correction : le compteur descendait dans les
  sous-arbres sautés par React, dont les drapeaux sont périmés ; il s'arrête maintenant quand
  `fiber.child === alternate.child`, la règle des DevTools. Seconde correction : l'enveloppe d'un `memo` à
  comparateur (tag 14) n'est plus comptée, sinon chaque ligne mémoïsée comptait deux fois.
- **CLS** relevé pendant chaque scénario : 0 partout, avant comme après.

Fichiers bruts : `docs/perf-interactions/mesures/interactions-{avant,apres}-volume-{cpu1,cpu4,renders}.json`.
Les fichiers `interactions-avant-{cpu1,cpu4,renders}.json` (sans suffixe `volume`) sont le premier tour, sur le petit
compte de démonstration, avec l'ancien compteur. Ils sont gardés pour trace, mais ne sont pas comparables.

## Ce qui a été vérifié sans changement

- **Modales et tiroirs** : le focus va dans la modale à l'ouverture, Tab y reste piégé, Échap ferme, et le focus revient
  à l'élément qui l'avait ouverte (`components/modal/use-modal-accessibility.ts`). Les `<dialog>` natifs (Mon CV) font
  de même. Seule exception, corrigée : la palette ⌘K posée par-dessus une fiche (ligne 7).
- **Mouvement réduit** : une règle globale (`globals.css` § `prefers-reduced-motion: reduce`) coupe animations et
  transitions. Les plis (`grid-template-rows`) et l'entrée en cascade (plafonnée à 8 lignes) la respectent.
- **Motion de #192** : les durées et courbes passent par les jetons de `tokens.css` (`--t-fast`, `--t-med`,
  `--t-modal`…). Aucun `transition: all` dans l'app, et pas de GSAP.
- **Clignotement de thème** : le changement clair / sombre fait recalculer le style de tout le document (35 ms à ×4),
  sans flash ni décalage (CLS 0).
- **Glisser-déposer du Pipeline** : il n'y a pas de dnd-kit (l'ancien commentaire de `globals.css` le citait, il a été
  corrigé). C'est le glisser natif HTML5 : le navigateur dessine le fantôme, React ne voit que dragstart, dragover
  (une fois par tuile) et drop.
- **Listes non virtualisées** : la virtualisation n'est pas nécessaire aux volumes mesurés. L'Inbox est déjà fenêtrée
  par 120. Les 400 contacts tiennent en 13 ms à ×4 une fois les lignes mémoïsées. Montrer les 160 échéances passées
  coûte 40 ms à ×4. Virtualiser casserait Ctrl+F (règle du tableau des Entreprises) et le défilement au clavier, pour
  rien de mesurable ici.
- **390 px** : aucune mise en page n'a changé. Seuls des composants mémoïsés et deux survols réservés aux pointeurs
  fins, qui ne s'appliquaient déjà pas au doigt.

## Ce qui reste, et pourquoi

- **Le store entier à chaque écriture** (`useAppState` renvoie tout l'état, `lib/store.tsx` ; idem
  `useNetworkState`). La barre latérale, la barre du haut et la fiche se redessinent à chaque écriture : 80
  `side-link` et ~100 icônes par geste dans « Menu du compte » ou « Réglages : cocher ». La vraie correction, ce sont
  des abonnements par sélecteur (`useSyncExternalStore` + sélecteur + égalité). Elle touche tous les écrans, ce
  n'est plus une « correction sûre » de ce chantier, et le coût mesuré reste petit (< 40 ms à ×4).
- **Replier la barre latérale** : 39 ms à ×4, sans rendu en trop. C'est la transition de largeur qui remet en page
  tout l'écran à chaque frame. La passer en `transform` demanderait de revoir la mise en page de la coque :
  hors brief (pas de changement de produit).
- **Ouvrir une fiche** : 44 à 65 ms à ×4. C'est le montage de la fiche elle-même (sections, éligibilité, historique),
  et le seul geste qui en approche le budget. Piste : monter les sections du bas au repos. Non fait : c'est le
  chargement de la fiche (axe kperf-chargement).
- **Entraînement › code** : `practice-workspace.tsx:135-138` fait tourner une horloge chaque seconde, et tout l'atelier
  se redessine, éditeur compris. Non mesuré, coût probable de l'ordre de la milliseconde. Correction simple pour plus
  tard : sortir l'horloge dans son propre composant.
- **Leviers, Entraînement (questions), Veille** : mêmes lignes non mémoïsées (`levier-row.tsx`,
  `questions-page.tsx`), mais mesurées à 7 et 19 ms à ×4. Rien à gagner de sensible aujourd'hui.
- **Modale « choisir une offre » de Mon CV** (`offer-picker.tsx`, `<dialog>` natif) : elle s'ouvre sans transition,
  contrairement aux autres modales (`--t-modal`). Durées hors jetons : `onboarding.css` (160, 260, 320 ms),
  `training.css:220` (160 ms), `globals.css` `.todo-box` (140 ms). Ce sont des écarts de cohérence, pas de
  vitesse : à reprendre dans une passe de design, pas ici.

## Pour les autres axes

- **kperf-chargement (#201)** :
  - **Aujourd'hui : cartes qui apparaissent après coup.** `ProfileChecklist` (`components/today/profile-checklist.tsx`)
    et `TodayMailAttention` (`components/mail/mail-attention.tsx`) rendent `null` jusqu'à leur lecture, puis la carte
    s'insère en haut et pousse le reste. C'est un décalage au chargement, pas pendant un geste (CLS 0 dans les
    scénarios) : il faut une place réservée ou un squelette.
  - **Mon CV, le Jury** (`components/cv/jury-block.tsx`) montre « pas encore de CV » le temps de sa lecture, puis la
    vraie ligne : même famille de flash au chargement.
- **kperf-donnees (#200)** :
  - **Export CSV** du Pipeline et des Entreprises (`bookCsv`) : il se calcule de façon synchrone dans le clic. Sans
    effet au volume mesuré, mais il grandit avec toutes les saisons.
  - **Écritures du store** : `saveNotes` réécrit l'état à chaque caractère (seule l'écriture en base est différée).
    Avec des abonnements par sélecteur (voir « Ce qui reste »), le coût disparaîtrait.

## Gardes

`app/src/lib/__tests__/interactions-guards.test.mts` (`npm test`). Ces tests échouent si :
- l'une des lignes `FeedRow`, `ContactRow`, `Row`, `SummaryRow` ou `MailItem` n'est plus enveloppée dans `memo`,
  ou reçoit une flèche ou un objet écrit dans le JSX ;
- l'un des objets stables (`rowActions`, `openRow`, `ctx`, `stepCell`, `rowProps`, `pick`) perd son `useMemo` ou
  son `useCallback` ;
- la recherche du Réseau n'est plus différée ;
- la palette ⌘K ne marque plus Échap comme traité, ne rend plus le focus, ou si le piège de la fiche ne la laisse
  plus garder le focus ;
- un `:hover` qui déplace ou agrandit sort d'un `@media (hover: hover)`.

Contre-épreuve : en réintroduisant chaque défaut un par un, le test correspondant échoue.

## Vérifié en local

`npx tsc --noEmit` ✓, `npx eslint src` ✓ (une alerte déjà présente dans `lib/training/items.ts`), `npm test` ✓
(1 519 réussis, 0 échec), `next build` ✓. CI · App est désactivée sur GitHub : ces vérifications sont faites en local.
