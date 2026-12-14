# Admin v3, finition 1 : chargements, états vides, lectures ratées

Brief : `admin-v3-finition-1` (boucle). Base : `0ab4d3a0` (fusion de la #271, la barre latérale).
En parallèle : `admin-v3-finition-2` (le mouvement) ; partage des fichiers dans le brief.

## Objectif

Changer de section sans que rien ne saute, clignote ni reste blanc ; un bloc dit toujours lequel de ses
trois états il montre (en lecture, vide, lecture ratée), d'une seule façon. Aucune migration, aucune RPC,
aucun appel de plus par page.

## Critère de fin

`tsc`, `eslint`, `npm test`, `build` verts ; bancs lot 5, barre et pages verts ; banc des états vert
(CLS = 0 entre squelette et page sur les 7 sections à 1440 et 390, budget d'appels identique) ; captures
de chaque état ; PR ouverte, non fusionnée.

## Inventaire (main au 14/12, `0ab4d3a0`)

Lecture : ✓ juste, à garder · ✗ manque ou faux · ~ existe sous une forme locale à ramener à la règle.

### Mise en page (`admin/layout.tsx`)

| Bloc | Chargé | En lecture | Vide | Lecture ratée |
|---|---|---|---|---|
| Barre, pastilles | ✓ une pastille par entrée | ✗ la mise en page attend `admin_overview` avant tout rendu : les `loading.tsx` arrivent après | ✓ aucune pastille | ✗ `catch(() => null)` : aucune trace, la barre s'affiche comme si tout allait bien |

### Vue d'ensemble (`/admin`) : `admin_overview`, `admin_accounts`, `admin_jobs_health`

| Bloc | Chargé | En lecture | Vide | Lecture ratée |
|---|---|---|---|---|
| Page | ✓ | ✗ pas de `loading.tsx` | | ✗ une lecture ratée sur trois fait tomber la page entière (`app/error.tsx`, hors admin) |
| Phrase-relevé | ✓ | ✗ | ✓ « Aucun compte pour l'instant… », « Pas encore de relevé d'hier… » | ✗ |
| À traiter | ✓ | ✗ | ~ `adm-treat-empty` « Rien à traiter. Relevé à 10:02. » | ✗ |
| Les chiffres | ✓ | ✗ | ~ « — » + « pas encore calculé par la base » (base sans la 245) | ✗ |

### Comptes (`/admin/comptes`) : `admin_accounts`, `admin_accounts_money`

| Bloc | Chargé | En lecture | Vide | Lecture ratée |
|---|---|---|---|---|
| Page | ✓ | ✗ pas de `loading.tsx` | | ✗ page entière |
| Totaux | ✗ « 9 comptes » face à « Tous 10 » | ✗ | ✓ | ~ revenu : « pas encore lisible ici » (fonction absente) ; une vraie erreur fait tomber la page |
| Registre | ✓ | ✗ | ~ `acc-empty`, trois phrases justes | ✗ |
| Fiche : faits | ✓ (la ligne s'affiche tout de suite) | ~ `acc-skeleton`, quatre barres | | ✓ phrase + « Réessayer » |
| Fiche : chronologie | ✓ | ~ | ~ `acc-empty` « Rien à montrer pour l'instant. » | ✗ une chronologie illisible fait échouer toute la fiche |
| Fiche : coût par travail | ✓ | ~ | ~ `acc-empty` | (avec la fiche) |
| Fiche : compte disparu | ✓ « Compte introuvable » | | | |

### Argent (`/admin/argent`) : `admin_overview`, `admin_money_detail`

| Bloc | Chargé | En lecture | Vide | Lecture ratée |
|---|---|---|---|---|
| Page | ✓ | ✗ pas de `loading.tsx` | ~ `block-empty` si la base n'a pas l'argent | ✗ page entière |
| Les chiffres | ✓ | ✗ | ✓ dans les règles (`moneyFigures`) | ✗ |
| Revenu mensuel (courbe) | ✓ | ✗ | ~ phrase lue seulement par un lecteur d'écran, courbe vide à l'œil | ✗ |
| Ce qui a changé | ✓ | ✗ | ✓ lignes « is-empty », tiret dans la colonne | ~ `NO_DETAIL` (fonction absente) |
| À surveiller (3 listes) | ✓ | ✗ | ~ `adm-quiet`, phrases justes | ~ `NO_DETAIL` |
| D'où viennent les abonnés | ✓ | ✗ | ~ `adm-quiet` | ~ `NO_DETAIL` |
| Parcours des inscrits | ✓ | ✗ | ~ `adm-quiet adm-money-note` | ~ « pas encore lisible en base » |
| Détail des paiements (pli, Stripe à la demande) | ✓ | ~ « Lecture chez Stripe… » | ~ `adm-quiet` | ✓ dit par l'action |

### IA (`/admin/ia`) : `admin_overview`, `admin_ai_detail`, `admin_jobs_health`

| Bloc | Chargé | En lecture | Vide | Lecture ratée |
|---|---|---|---|---|
| Page | ✓ | ✗ pas de `loading.tsx` | | ✗ page entière |
| Les chiffres | ✓ | ✗ | ✓ | ~ « — » + « pas encore lisible en base » ; ✗ sur erreur, la dépense tomberait à 0 € |
| Par usage · Au plafond | ✓ | ✗ | ~ `adm-quiet` | ~ `NO_DETAIL` |
| Les plus coûteux · Échecs | ✓ | ✗ | ~ `adm-quiet` | ✗ |
| Travaux à reprendre | ✓ | ✗ | ~ `block-empty` | ✗ ; « Rejouer par cause » n'est dit nulle part (il vit dans ⌘K) |

### Santé (`/admin/sante`) : `admin_health`

| Bloc | Chargé | En lecture | Vide | Lecture ratée |
|---|---|---|---|---|
| Page | ✓ | ✗ pas de `loading.tsx` | | ✗ page entière |
| Phrase de tête | ✓ | ✗ | ✓ « Rien à signaler… » | ✗ |
| Tâches du jour | ✓ | ✗ | (six lignes fixes) | ✗ |
| Interrupteurs | ✓ | ✗ | | ~ `adm-quiet hs-note` (fonction absente) |
| Travaux en attente | ✓ | ✗ | ✓ « rien n'attend » | ~ « — » + « pas encore lisible en base » |
| Marge de la base | ✓ | ✗ | ~ `adm-quiet hs-note` « Aucun relevé du quota… » | ✗ |

### Support (`/admin/support`) : `admin_health`, `admin_audit_recent`

| Bloc | Chargé | En lecture | Vide | Lecture ratée |
|---|---|---|---|---|
| Page | ✓ | ~ six barres génériques (`AdminPageWait`) | | ✓ bloc par bloc |
| Phrase de tête | ✓ | ~ place réservée | ✓ | ✓ `notRead` |
| Suppressions · Comptes suspendus | ✓ | ~ | ~ `adm-quiet hs-note` | ~ `notRead` dans `hs-note`, sans marque |
| Gestes récents | ✓ | ~ | ~ `adm-quiet hs-note` | ~ |
| Trouver un compte | ✓ | ✓ « Recherche… » | ✓ | ✓ |

### Journal (`/admin/journal`) : `admin_audit_recent`

| Bloc | Chargé | En lecture | Vide | Lecture ratée |
|---|---|---|---|---|
| Page | ✓ | ~ six barres génériques | ✓ dans la phrase de tête (`journalReading`) | ✓ `notRead` dans `adm-reading is-warn` |

### Ce que l'inventaire borne

- **À faire** : cinq `loading.tsx` (Vue d'ensemble, Comptes, Argent, IA, Santé) et les deux existants à la
  forme de leur page ; les lectures de cinq pages rendues bloc par bloc (`Reading<T>` : lu, absent, raté) ;
  une seule forme pour vide / absent / raté (`AdminState`, `.adm-state`) à la place de `block-empty`,
  `adm-quiet` en paragraphe, `hs-note adm-quiet`, `acc-empty`, `adm-treat-empty` ; `error.tsx` de l'admin
  (il n'y en a aucun) ; la barre qui dit « non lu ».
- **À ne pas refaire** : les phrases déjà justes (elles passent seulement par la forme commune), les règles
  de Support et du Journal, la fiche en erreur avec « Réessayer », les tirets des cellules de tableau (une
  cellule sans valeur n'est pas un bloc vide).

## Étapes

1. Règles pures, test d'abord : `Reading`, `unreadOf` / `unreadLine` (vide ≠ non lu ≠ absent), phrases ; `navBadges`
   sans vue d'ensemble ; totaux de Comptes face à « Tous ».
2. Lectures bloc par bloc (`lib/admin/server.ts`) et pages rebranchées.
3. Forme commune (`components/admin/block-state.tsx`, `styles/admin-etats.css`), variantes locales retirées.
4. Squelettes (`components/admin/skeletons.tsx`) et sept `loading.tsx` ; `admin/error.tsx`.
5. Mise en page : trace de l'erreur, pastilles « non lu », barre rendue sans attendre la lecture si le budget tient.
6. IA : la phrase qui nomme ⌘K.
7. Banc `docs/plans/admin-v3-finition-1/bench/check_states.py` : CLS, géométrie, budget, captures des états.
8. `design-critique`, `mp-code-review`, `prelaunch`, docs, PR (non fusionnée).

## Décisions

- Un squelette montre ce qui est déjà vrai (titre de page, titres de section, en-têtes de colonnes) et ne
  remplace par des barres que ce qui vient de la base : les titres ne bougent pas quand la page arrive.
- Les barres n'apparaissent qu'après 190 ms (`animation-delay`, jeton `--t-med`, aucune minuterie) : une page rapide ne
  montre jamais de squelette. La pulsation est la seule animation ajoutée, coupée en mouvement réduit.
- Pour capturer un squelette, le banc ralentit la base (d'une section à l'autre, un verrou sur les tables lues ; au
  chargement direct, les fonctions propres à la page dorment 2,5 s, la vue d'ensemble répond) ; pour une lecture ratée, il retire le droit d'exécuter la fonction (`revoke execute …
  from authenticated`, rendu en `finally`) ; pour le vide, il efface les données du banc, en dernier. Les
  lectures partent du serveur de l'app : une route Playwright ne les voit pas. Le code de l'app n'est pas
  modifié pour ça.
- La Vue d'ensemble vit dans un groupe de routes, `app/admin/(vue)/` : son `loading.tsx` ne sert alors
  qu'à elle. Posé à la racine de `/admin`, il aurait été le repli de toutes les sections.
- La mise en page attend `admin_overview` (lue une fois, `cache()`), comme depuis la #271. La reprise 2 du brief (la
  barre tout de suite, les pastilles ensuite) a été essayée deux fois puis retirée, comme le brief le prévoyait « si
  ça casse » : sous `<Suspense>`, la barre était démontée puis remontée ; par une promesse, la page restait parfois
  figée après un geste (section suivante).
- « Non lu » a une seule règle : `unreadOf` (raté ou pas encore lisible) et `unreadLine` (la phrase), un
  seul composant (`UnreadNote`). `missing` couvre « fonction absente de cette base » et « paiement pas branché ».
- La place réservée à la phrase de tête est celle de l'état calme (une ligne). Une phrase plus longue
  (alerte, téléphone) pousse la suite : c'est dit dans la PR, mesuré par le banc, pas masqué.
- Dans un tableau ou une ligne flex du squelette, une barre en pourcentage ne pèse rien dans le partage
  des colonnes : largeurs fixes en `ch` (`CELL_W`).
- Mesure et capture séparées : une capture pleine page crée des entrées `layout-shift` marquées
  `hadRecentInput`. Le banc mesure d'abord, capture ensuite, sur un second chargement.
- « En perte » ne se compte pas sans le revenu par compte : la puce dit « — », la liste dit que la marge
  est inconnue (`viewCounts`, `registryEmpty`, tests). Un « 0 » y serait un chiffre inventé.
- Une section dont tous les blocs partagent la même lecture ratée le dit une fois (Argent › À surveiller),
  pas une fois par bloc.
- La courbe du revenu sans rien à tracer (aucun relevé, ou un seul jour) le dit dans son cadre, qui garde sa
  hauteur (`curveNote`, testée) : avant, seul un lecteur d'écran l'apprenait.
- Ce qui ne sert qu'à des lignes s'efface avec elles (Comptes : rappel des touches, tri au téléphone). Le
  squelette n'écrit que ce qui sera vrai dans tous les cas : la phrase de la palette d'IA, affichée seulement
  s'il y a des travaux à rejouer, n'y est pas.
- Au téléphone, le banc capture à la hauteur du document : la barre du bas (fixe) se pose en bas de l'image.

## « Rendre l'accès » figé : la cause de l'aggravation, les mesures, ce qui reste

Sur Support, après « Rendre l'accès », la ligne du compte restait parfois à l'écran alors que l'écriture était faite.
L'action serveur finit par `refreshAdmin()` (`revalidatePath`) : sa réponse apporte déjà la page à jour. L'écran
demandait EN PLUS `router.refresh()`. Deux remplacements complets de la page s'empilaient, et React/Next restait
parfois sur l'ancien affichage, les deux réponses étant pourtant arrivées entières et à jour. Le défaut existait déjà
sur `main`, rare ; la promesse passée à la barre par ce lot le rendait fréquent.

| Variante | Geste figé, processeur ×1 | ×4 | Deux relectures empilées exprès, ×1 | ×4 |
|---|---|---|---|---|
| Ce lot avant correctif (promesse + `router.refresh()`) | 3 / 20 | 11 / 20 | (non mesuré) | (non mesuré) |
| `main` (aba017d3) | 1 / 20 | 0 / 20 | 0 / 40 | 0 / 40 |
| Pastilles attendues, `router.refresh()` gardé | 1 / 20 | 0 / 20 | 0 / 40 | 0 / 40 |
| Promesse, sans `router.refresh()` | 0 / 40 | 0 / 40 | 5 / 40 | 9 / 40 |
| Promesse + `startTransition` | (non mesuré) | (non mesuré) | 6 / 40 | 6 / 40 |

**Correctif** : ce qui l'aggravait est retiré. `router.refresh()` en double supprimé (`support-sections.tsx`,
`admin-palette.tsx`) ; la mise en page attend les pastilles. Les autres gestes (suspendre ou rendre l'accès depuis la
fiche, interrupteurs, rejeu par la palette) passent par la même action et une seule relecture : vérifiés au banc, étape
« gestes ». « Offrir des mois » suit le même chemin dans le code, mais demande Stripe : non joué au banc.

**Ce qui reste, et qui n'est pas réparé** : un figement rare, présent sur `main` avant ce lot. Même boucle, même
machine, processeur ×1, les deux versions compilées jouées en alternance, serveur neuf à chaque manche (15/12) :

| Boucle | `main` (aba017d3) | Ce lot |
|---|---|---|
| 4 manches de 40, requêtes écoutées | 3 / 160 | 1 / 160 |
| 3 manches de 20, sans écoute (la quatrième perdue : navigateur effacé par une autre session) | 0 / 60 | 0 / 60 |

Le taux varie d'un moment à l'autre : sur ce lot seul, d'autres séries ont donné 0 / 120, 4 / 80 et 3 / 30. L'écart
entre les deux versions ci-dessus n'est donc pas une amélioration prouvée, seulement l'absence d'aggravation.

- **Ce qu'on voit** : l'écriture est faite en base, « Accès rendu. » s'affiche, mais la ligne reste et son bouton
  demeure inactif (la transition de React ne finit pas). Recharger la page montre l'état juste.
- **Écarté par la mesure** : une seconde relecture (un seul POST part) ; une annulation par un script (aucun appel à
  `cancel` ni `abort`) ; la réponse coupée (`ERR_ABORTED`), vue aussi sur 36 gestes réussis sur 90 ; la mémoire
  ramassée en plein flux (ramassage forcé : 0 / 30 ; réponse tenue en référence : encore 1 / 80).
- **Cause non trouvée**, sans doute dans Next 15.5.29 ou son React. À remesurer à la prochaine montée de version.
- **Conséquence au banc** : l'étape « gestes » répète le geste et peut donc échouer de temps en temps. Le contrôle
  n'a pas été assoupli et aucun rechargement forcé ne masque le défaut.

## Restes de la finition 2 repris ici

- **Fiche d'un compte** : aucune entrée quand la page s'ouvre sur son adresse (`data-entry="still"`) ; fermée à la
  souris ou au doigt, elle sort en 180 ms (`--t-modal`, `data-leaving`, `inert`) et se laisse rouvrir en route ; au
  clavier et en mouvement réduit, elle disparaît aussitôt. Aucune minuterie : la fin de la sortie est celle du CSS.
- **Trait d'attente** (`.adm-progress`) : sorti de la colonne, il glisse avec le fond de la barre (même durée, même
  courbe). Mesuré à 1920 px : écart constant pendant les 160 px du trajet.

## État

- [x] 1 règles · [x] 2 lectures · [x] 3 forme commune · [x] 4 squelettes · [x] 5 mise en page · [x] 6 IA
- [x] 7 banc · [x] 8 critique, revue, prelaunch, docs, PR
