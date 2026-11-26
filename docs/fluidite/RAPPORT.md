# Fluidité de l'app — rapport (24-27/11/2026)

Verdict de départ (Ben, 24/11) : un flash au dépliage, l'Entraînement « ultra saccadé » d'une catégorie à l'autre, de la
latence de la landing à l'app et entre les écrans. Barre visée : une réponse visible en moins de 100 ms à chaque clic,
aucun saut ni écran figé, des transitions courtes (150-250 ms, `transform`/`opacity`, mouvement réduit respecté).

En une phrase : le plus gros du « saccadé » n'était pas du rendu lent mais des **clics que le routeur de Next jetait**.
Les catégories de l'Entraînement et les changements d'écran passaient par la file d'actions du routeur en même temps que
des lectures lancées au montage par des actions serveur. Les deux sont sortis de cette file. Ce qui reste lent, c'est le
serveur lui-même (pages `force-dynamic` sur une base Nano) : ce sont des décisions de produit ou d'infra, listées à la fin.
Le tour 2 (25/11, décisions de Cowork) sert une revisite sans aller au serveur, sans jamais montrer une donnée d'avant
une action : cache des écrans de 30 s vidé par toute écriture, préchargement à l'approche, plis qui glissent (section
« Tour 2 »).

## Protocole

- **Build de production uniquement** (`next build` puis `next start`), jamais `next dev`. Banc :
  `scripts/perf/fluidite-bench.sh` (Postgres + PostgREST locaux, faux Auth de `scripts/opening`, **120 ms ajoutées à
  chaque requête** à la base, l'ordre de grandeur de Supabase vu de Lausanne). Compte du propriétaire, données de
  `scripts/perf/fluidite-seed.sql`. Lectures faites sous le rôle `authenticated` avec un vrai JWT, jamais service-role.
- **Avant** = `origin/main` (6731557b) compilé et servi sur le même banc (port 3122). **Après** = la branche (port 3121).
  Même version du script dans les deux cas.
- `scripts/perf/fluidite-clicks.mjs` : Chromium headless 1440×900, un seul navigateur. Il fait 3 passes « rapides »
  (250 ms entre deux clics, quelqu'un qui navigue vite) et 2 passes « calmes » (2,5 s). Résultats bruts :
  `mesures/avant2-*.{txt,json}` (`main`) et `mesures/apres-*.{txt,json}` (branche).
- **Ce que mesurent les colonnes.** On donne la médiane de toutes les passes.
  - *appui* : `pointerdown` → premier changement du DOM, mesuré dans la page. C'est ce que ressent la personne.
  - *fini* : clic → état final à l'écran (adresse, repère de la page, plus de squelette). Ce temps inclut ~50 ms de
    délai propre à Playwright.
  - *perdus* : clics dont l'état n'est jamais arrivé en 10 s.
- **Landing → app** : `scripts/perf/fluidite-entry.mjs`, en prod réelle sans compte, 5 passes jusqu'à `/login`.
- **Limites.**
  - Le headless sans GPU rend peu d'images : 6 à 10 pendant un repli de 190 ms. Les « sauts par image » de la barre
    latérale sont donc des majorants, et le ralenti ×0,1 sert à juger le mouvement.
  - En headless, la 3D et la vidéo de la landing tournent vers 1 image/s (rendu logiciel). Le temps clic → `/login` qui
    en sort n'est pas celui d'un Mac et n'est pas retenu.

## Problèmes, par gravité ressentie

| # | Où | Symptôme | Cause prouvée | Correction | Avant | Après |
|---|---|---|---|---|---|---|
| 1 | Entraînement › catégories (C++ → Calcul mental, Estimation → Finance…) | Le clic ne fait rien, ou la liste change d'un bloc 0,3 à 0,6 s plus tard ; aucun mouvement | Chaque catégorie était un `<Link>` : une **navigation serveur** de toute la page `force-dynamic` (1 RSC + 7 lectures). Pendant l'aller-retour, l'ancienne liste reste figée. **Clics perdus :** la requête part et revient (~150 ms), mais le routeur ne l'applique jamais (ni `pushState`, ni filtre actif), parce qu'il l'écarte dans sa file d'actions (`dispatchAction`, `app-router-instance.js`) quand une action serveur lancée au montage est en vol. Cas tracé : l'action finit 21 ms après le clic. Au calme (3,5 s après le chargement), les mêmes clics passent. | La banque est déjà entière dans la page : le filtrage par compétence, épreuve, état, tri et recherche se fait dans le navigateur (`bank-facets.tsx`, `space-bank.tsx`). L'adresse suit par `history.pushState` (retour/avance conservés, `bank-url.tsx`). La liste change en fondu court depuis 0,35 (`.swap-in`, `--t-med`). | perdus **10/15** (rapide), **7/10** (calme) · appui **194 / 274 ms** · fini **315 / 362 ms** · 1 RSC + 7 lectures par clic | perdus **0/15**, **0/10** · appui **3 / 4 ms** · fini **143 / 90 ms** · **0 requête** |
| 2 | Changement d'écran (barre latérale) | Rien ne bouge pendant ~0,1 s après le clic, puis un squelette générique. Parfois la navigation se perd ou l'écran reste figé. | (a) Aucun retour avant l'arrivée de la page. (b) **18 lectures que l'écran lance seul étaient des actions serveur** : Courrier, quota et rappels de préparation dans le shell, Repostuler et Aujourd'hui, la vue de l'Inbox, 3 sur Mon CV, 5 sur Réglages, 4 à l'ouverture d'une fiche. Next 15.5 les met en file une par une, et un clic de navigation pendant que l'une d'elles est en vol jette son résultat puis relit toute la page (`needsRefresh` → `ACTION_REFRESH`). | Les lectures passent par `POST /lecture/<nom>` (`app/lecture/[nom]/route.ts`). C'est une liste fermée de lectures, avec les mêmes fonctions, la même session, le même paywall (402) et la même origine exigée ; elles partent en parallèle et ne touchent plus au routeur. Le lien s'allume dès l'appui et la page part au relâchement (WCAG 2.5.2). Si la page tarde plus de 150 ms, un trait de 2 px progresse (`nav-pending.tsx`). La page qui remplace le squelette arrive en fondu (`RevealMark`). | appui **76 / 107 ms** (1re visite / revisite) · fini 586 / 555 ms · 1 navigation perdue sur 36 | appui **1 / 1 ms** · fini 564 / 531 ms · **0/36** |
| 3 | Barre latérale, « Déplier » / « Replier » (le « flash ») | Le bouton cliqué disparaît une ou deux images, la liste saute, les libellés sont coupés (« Aujo… ») | À la première image, la mise en page dépliée s'applique alors que la colonne fait encore 56 px de large. Le bouton sort de la barre (coupé), les liens sautent de 28 à 39 px. | Chaque élément glisse de son ancienne place à la nouvelle (FLIP : le JS mesure, CSS anime `translate`, `--t-med`, `sidebar-client.ts`). Au raccourci ⌘\, le changement est immédiat. | 1re image : bouton déplacé de **166 px**, invisible **2 images** ; au ralenti, libellés coupés pendant 5 à 6 images | 1re image : **0 px**, invisible **0 image** ; au ralenti, libellés coupés pendant 3 images |
| 4 | Inbox, déplier un groupe | Rien jusqu'au retour du serveur. « Afficher plus » clignote en « Chargement… » et la liste se vide un instant. | Chaque dépliage relisait `inbox_view` sur le serveur : aucune vue gardée côté client. | Les vues récentes sont gardées 60 s et relues derrière (`use-inbox-view.ts`). Le groupe se rouvre aussitôt avec ce qu'on avait déjà. | fini **568 / 365 ms** (rapide / calme) | fini **108 / 122 ms** |
| 5 | Fiche d'offre, « Texte de l'annonce » | Le pli s'ouvre vide, affiche « Chargement… », puis le texte tombe d'un coup | Les 4 lectures de l'ouverture (description, éligibilité, contacts, expiration) étaient des actions serveur **en file** : le texte attendait les trois autres. | Lectures par `/lecture`, en parallèle. Le texte est lu dès que le pli est visé (survol, focus) ; si l'on referme le pli avant qu'il soit arrivé, la lecture repart à la prochaine ouverture. | fini **840 / 326 ms** | fini **249 / 233 ms** |
| 6 | Pipeline, ouvrir une fiche | Petite attente | Même file d'actions qu'au n° 5 | Même correction | fini 202 / 229 ms | fini 166 / 69 ms |
| 7 | Toute page servie après un squelette | Squelette, puis page entière d'un coup (coupure franche) | Aucune transition entre `loading.tsx` et la page | Fondu de 190 ms sur l'opacité, seulement quand un squelette a été montré (une page arrivée prête garde sa seule transition de page). Mouvement réduit : rien. | — | — |
| 8 | Landing → `/login` (prod réelle) | Le premier écran de l'app arrive tard | `app.kairocareer.app` n'est pas l'origine de la landing : DNS + TCP + TLS sont payés au clic. Connexion **250-400 ms**, TTFB de `/login` **436-708 ms** (médiane 570), DOM prêt à 1,1-1,4 s ; 25 ressources, 153 Ko de JS, 65 Ko de CSS. | **Pas dans cette PR** (dépôt de la landing) : `<link rel="preconnect" href="https://app.kairocareer.app">` sur la landing, et préchargement de `/login` au survol du bouton (Speculation Rules, même site). Gain attendu : la connexion entière, soit 250-400 ms. | voir colonne cause | — |
| 9 | Entraînement, onglets d'espace (fit / code / technique) | Changement d'espace = changement de page | Navigation serveur de la page `force-dynamic` (1 RSC + 7 lectures), comme un changement d'écran | Appui ressenti tout de suite (comme le n° 2) ; le temps serveur ne change pas | appui 85 / 106 ms · fini 574 / 579 ms | appui **1 / 2 ms** · fini 754 / 588 ms (*) |

(*) Onglets : quatre séries dédiées, alternées entre les deux builds, donnent `main` 619-664 ms et la branche
668-699 ms. Les distributions se recouvrent (513 à 807 ms des deux côtés) : aucune différence réelle mesurée. Le 754 ms
de la passe rapide vient de ses passes 2 et 3.

**Mise en page.** Les décalages cumulés (CLS) valent 0 partout, avant comme après. **Navigations bloquées** (8 tours
`/entretiens → /entrainement → /leviers`) : **0/24** sur la branche finale.

## Corrections, et pourquoi elles sont sûres

- **Aucune donnée, aucune migration, aucun changement produit.** Les écritures (enregistrer, « Réessayer ») gardent
  leurs actions serveur. Seules les lectures que l'écran lance seul passent par `/lecture`.
- **`/lecture/<nom>`** (test : `app/src/lib/__tests__/lecture-route.test.mts`).
  - Liste fermée (`read-registry.ts`) : un nom hérité d'un objet comme `__proto__` donne 404.
  - Même origine exigée (403), 16 Ko d'arguments au plus (413), un tableau JSON obligatoire (400).
  - Le paywall répond 402, comme pour une action. Une erreur remonte à `onRequestError` (journal + Sentry).
  - La route est hors de `/api/*` exprès : la règle du pare-feu Vercel (60 POST par minute et par IP,
    `docs/ABUSE-LIMITS.md`) ne comptait pas les actions qu'elle remplace, et ouvrir une fiche en fait quatre.
- **Filtres de l'Entraînement.**
  - Le `pushState` utilisé est celui que Next corrige : il écrit l'état du routeur, si bien qu'un retour arrière
    depuis une autre page retrouve la banque filtrée (vérifié).
  - L'historique natif a été écarté : Next ignore un `popstate` sans état (`app-router.js`, `if (!event.state)
    return`), et le retour arrière depuis une autre page casserait.
  - Les liens vers une autre page (ou un autre espace) restent des navigations ordinaires, préchargées.
- **Motion** (`DESIGN.md` § Motion, paragraphe « Fluidité ») : rien que les tokens existants (`--ease`, `--t-med`,
  `--t-press`), plus deux tokens neufs (`--t-progress`, `--t-progress-delay`). Uniquement `transform` et `opacity`. Le
  mouvement réduit rend tout immédiat.
- **Vérifié dans le navigateur, sur le build final.**
  - Lien allumé à l'appui ; relâché ailleurs, il s'éteint et rien ne part.
  - Trait au repos après chaque navigation, y compris en ouvrant une fiche sur place.
  - Fondu posé après un squelette.
  - `?espace=` conservé dans les liens de tri.
  - Filtre sur place sans aucune requête ; retour et avance ; retour depuis une autre page.
  - Aucune erreur de page.

## Mécanismes de Next 15.5 en jeu (pour les prochains chantiers)

1. **File d'actions du routeur** (`node_modules/next/dist/client/components/app-router-instance.js`, `dispatchAction`).
   - Les actions serveur passent une par une.
   - Une navigation qui arrive pendant une action marque celle-ci « jetée ». Si c'était une action serveur, la page
     entière est relue une fois après la navigation.
   - Conséquence : **ne jamais lire au montage par une action serveur**. Passer par `read()` (`lib/read.ts`).
2. **`loading.tsx` est nécessaire.** Sans lui, 5 navigations sur 24 restaient en suspens (flux RSC reçu, arbre jamais
   validé). Sur la même copie de `main`, il y en avait 0 sur 24. Le squelette reste donc ; ce qui a changé, c'est le
   retour à l'appui, le trait et le fondu.
3. **`popstate` sans état ignoré** (`app-router.js`) : pour une adresse changée sur place, utiliser le `pushState`
   corrigé par Next, pas l'historique natif.

## Ce qui reste, et pourquoi ce n'est pas dans la PR

- **La première visite d'un écran** : squelette et ~0,5 s. Ce temps-là, c'est le serveur (pages du shell
  `force-dynamic`, plusieurs requêtes à 120 ms). Le tour 2 a réglé la revisite (cache de 30 s) et l'approche
  (préchargement) ; il reste un levier, à décider par Ben : une base hors de Nano (note perf du 26/10, froid à 3-6,7 s,
  le plancher de chaque écran).
- **Navigation pendant une écriture en vol.** Si l'on change de filtre ou d'écran pendant qu'une écriture (action
  serveur) est en cours, Next jette le résultat affiché de l'écriture et relit la page une fois. L'écriture elle-même
  est faite. C'est inhérent à la file de Next ; documenté dans `bank-url.tsx`.
- ~~Autres lectures au montage encore en actions~~ : faites au tour 2 (27 de plus, garde de test).
- ~~Hauteur animée des plis~~ : faite au tour 2 en `grid-template-rows` (`Fold`) ; restent les `<details>` natifs.
- **La colonne de la barre latérale s'anime encore en largeur** : toute la page est remise en page à chaque image du
  repli. Passer à une barre en surimpression (`transform`) changerait la mise en page du contenu : décision de design.
- **Squelettes de section** de Mon CV et Réglages : fidèles mais encore présents (lectures client au montage, désormais
  parallèles).
- **Landing → app** : le `preconnect` exact et sa mesure sont au tour 2 ; à poser dans le dépôt de la landing (n° 8).
- **View Transitions (React `<ViewTransition>`)** : dans Next 15.5, uniquement derrière `experimental.viewTransition`
  (désactivé par défaut, `config-shared.js`), qui fait passer toute l'app sur le React expérimental embarqué par Next
  (`compiled/react-experimental`). Ce n'est pas raisonnable en prod. Le besoin est couvert en CSS, conformément à
  `DESIGN.md` (motion en CSS seulement). La bibliothèque `motion` n'a pas été ajoutée pour la même raison.

## Tour 2 (25/11) : cache des écrans, préchargement, plis, landing

Décisions de Cowork (24/11) : **oui** au cache de 30 s des écrans, vidé tout de suite par toute écriture du compte ;
**oui** au préchargement à l'approche des liens et des onglets ; **non** au React expérimental ; hauteur des plis animée
seulement en `transform`/`opacity` ou `grid-template-rows` ; le `preconnect` de la landing va dans ce rapport.

### Ce qui change à l'écran

Même banc, même script (`fluidite-clicks.mjs`), build de production du 27/11 rebasé sur `main` (79c03139), rien
d'autre ne tournait pendant les séries. Médianes par famille d'interaction ; *squelettes* = passes où un squelette
s'est montré, sur le total. `main` = `mesures/avant2-*`, tour 1 = `mesures/apres-*`, tour 2 = `mesures/tour2-*`.

| Interaction (série rapide, 3 passes) | `main` | tour 1 | **tour 2** |
|---|---|---|---|
| Revisite d'un écran (12 écrans) | appui 109 ms · fini 529 ms · squelettes 36/36 | 1 ms · 556 ms · 36/36 | **2 ms · 147 ms · 6/36** |
| 1re visite d'un écran | 73 ms · 562 ms · 36/36 | 1 ms · 491 ms · 36/36 | **1 ms · 422 ms · 28/36** |
| Catégorie de l'Entraînement | 146 ms · 261 ms · **10/15 perdus** | 3 ms · 144 ms · 0 perdu | **5 ms · 66 ms · 0 perdu** |
| Onglet d'espace (fit / code / technique) | 85 ms · 574 ms · 9/9 | 1 ms · 754 ms · 9/9 | **2 ms · 442 ms · 6/9** |
| Déplier (Inbox, fiche, Pipeline) | 2 ms · 385 ms | 3 ms · 173 ms | **4 ms · 134 ms** |

| Série calme (2 passes, 2,5 s entre deux clics) | `main` | tour 1 | **tour 2** |
|---|---|---|---|
| Revisite d'un écran | 107 ms · 512 ms · 24/24 | 1 ms · 547 ms · 24/24 | **2 ms · 162 ms · 8/24** |
| 1re visite | 99 ms · 657 ms · 24/24 | 1 ms · 579 ms · 24/24 | **2 ms · 434 ms · 23/24** |
| Catégorie | 263 ms · 356 ms · **7/10 perdus** | 4 ms · 134 ms | **6 ms · 47 ms** |

| Série « survol » (2 passes, pointeur 250 ms sur le lien avant le clic) | `main` | **tour 2** |
|---|---|---|
| 1re visite d'un écran | appui 118 ms · fini 704 ms · squelettes 23/24 · 1 perdue | **3 ms · 340 ms · 5/24 · 0** |
| Revisite | 143 ms · 662 ms · 24/24 | **2 ms · 396 ms · 5/24** |

Lecture :
- **Revisite** : sur 10 écrans sur 12, plus aucun squelette ni aller-retour au serveur (0 requête à la base). Les deux
  exceptions sont `/cv` et `/reglages` : l'écran vient du cache, mais leurs sections relisent leurs données au montage
  (squelettes de section, § Ce qui reste). En série calme, les premiers écrans visités ont plus de 30 s quand on y
  revient (12 écrans × ~3 s) : ils sont relus, c'est la règle des 30 s.
- **Survol** : l'écran visé 80 ms est lu avant le clic, d'où 5 squelettes sur 24 au lieu de 23 à la première visite
  (les 5 restants : `/cv`, `/reglages`, une première Inbox). Le *fini* de cette série reste bruité par le survol de
  Playwright (pas de différence nette entre 1re visite et revisite).
- **Clics perdus : 0** sur les trois séries. **Décalages de mise en page (CLS) : 0** partout.
- **Purge vérifiée par une vraie écriture**, sur ce build (`/pipeline` revisité dans les 30 s) : sans écriture, 0
  requête ; après un « J'aime » dans l'Inbox (2 actions), l'écran est relu (2 requêtes) ; navigation lancée pendant
  l'écriture : relue ; aucune erreur de page.
- Bruts : `mesures/tour2-{rapide,calme,survol}.txt` et `.json`. La série du 25/11, lancée pendant un `tsc`, a été jetée.

### Cache des écrans, et pourquoi une action ne montre jamais une donnée périmée

- **Le cache.** `next.config.ts` : `experimental.staleTimes = { dynamic: 30, static: 30 }`. C'est une option du routeur
  de Next 15.5 : elle ne fait pas passer l'app sur le React expérimental (contrairement à `viewTransition`). Un écran
  vu ou préchargé il y a moins de 30 s s'affiche sans serveur, avec ses données d'alors.
- **La purge** (`lib/screen-cache.ts`, branchée une fois par le layout racine, donc aussi hors du shell : accueil,
  Capture rapide). Toute écriture du compte est reconnue à sa requête, sans lire son corps (`lib/account-write.ts`) :
  1. action serveur (en-tête `Next-Action`), qu'elle réussisse ou non ;
  2. route `/api/*` hors `GET`/`HEAD` (sauf `/api/client-error`, le relais des erreurs d'écran) ;
  3. écriture Supabase du navigateur (`/rest/v1/`, `/storage/v1/`, hors `GET`/`HEAD`).

  Le cache est vidé **au départ** de l'écriture (une navigation pendant qu'elle est en vol ne reprend pas un écran
  d'avant) et **à son arrivée** (un écran préchargé pendant l'écriture ne survit pas). Une écriture ajoutée demain est
  couverte sans rien faire.
- **Pourquoi pas `revalidatePath`.** Dans Next 15.5, c'est le seul moyen public de vider le cache du navigateur depuis
  une action, mais la réponse relit alors toute la page affichée : une lecture complète de plus à chaque écriture, trop
  cher sur la base actuelle. On vide donc `prefetchCache` par l'état interne du routeur (`getCurrentAppRouterState`).
  Si une version de Next le retire, la fin d'une écriture se rabat sur `router.refresh()` (public, plus cher) et
  `__tests__/screen-cache.test.mts` échoue (il vérifie les quatre appuis internes : l'état, `prefetchCache` en `Map`,
  `PrefetchKind.FULL`, et l'objet rendu par `useRouter()`).
- **Cas croisés**, tous relus une fois quand les écritures sont finies :
  - une navigation (clic de lien, ⌘K, raccourcis `j`/`k`, Échap) qui part pendant une écriture, ou une écriture qui
    part pendant une navigation : l'écran d'arrivée a pu être lu avant l'écriture ;
  - le retour arrière (ou avant) après une écriture : Next réaffiche la page de l'historique quel que soit le cache,
    elle est relue juste après ;
  - le retour sur l'onglet ou la fenêtre : les écritures faites ailleurs (extension du copilote, autre onglet, Claude
    par le MCP) ne se voient pas ici, le cache est vidé.
- **Les lectures ne doivent plus passer par des actions.** Une lecture en action serveur est prise pour une écriture
  et vide le cache. Le tour 1 en avait sorti 18 ; le tour 2 en sort **27 de plus** (45 au total dans `READS`) :
  recherche d'offres (⌘K, sélecteur de Mon CV), préparation, file d'envoi, Courrier et Gmail, formulaire officiel,
  recherche et contacts d'une fiche, règles de recandidature, offres adaptées (Wishlist, fiche), relève des travaux du
  modèle, Mon CV (jury, discussion), laboratoires, Chemins (y compris la recherche par `?entreprise=`), sources,
  captures d'entretien, détail d'un contact du Réseau, premières offres de l'accueil. Sonde finale : **0 action au
  montage** sur les 10 écrans, la Wishlist, une fiche et son Historique, Chemins par l'adresse, une fiche d'entretien.
  Garde : `__tests__/read-registry-usage.test.mts` échoue si un fichier du navigateur appelle une lecture de `READS`
  en direct (il a attrapé un oubli dans la fiche d'offre).
- **Vérifié dans le navigateur, sur le build de production** (banc, compte du propriétaire, rôle `authenticated`) :
  revisite de l'Inbox en moins de 30 s sans aucune requête ; un « J'aime » dans l'Inbox puis le Pipeline : relu, la
  Wishlist passe de 7 à 8 ; navigation lancée pendant l'écriture : relue ; retour arrière après une écriture : relu ;
  retour sur la fenêtre puis revisite : relue ; aucune erreur de page.

### Préchargement à l'approche

- Un lien d'un `<nav>` (barre latérale, onglets d'Entraînement, d'Entretiens, des Leviers, du Réseau) **visé 80 ms ou focalisé
  au clavier** : son écran complet est lu (`PrefetchKind.FULL`), le clic l'affiche sans attendre le serveur. Un simple
  passage du pointeur ne lit rien.
- **Tout lien interne pressé** : l'écran part au relâchement (WCAG 2.5.2), il est lu dès l'appui.
- Pas de lecture au survol des rangées de liste ni des liens du contenu : chaque rangée survolée coûterait un écran
  complet à la base.
- Un lien qui change l'adresse sur place porte `data-in-place` : ni préchargement, ni trait de navigation (fiche
  d'offre, filtres de l'Entraînement). Vérifié : les filtres ne font aucune requête ; un onglet `?type=` d'Entretiens
  survolé est préchargé et le clic arrive sans relire.
- Coût : chaque visée d'un lien de navigation est un rendu serveur complet. C'est le prix accepté par la décision.

### Plis

- `components/ui/fold.tsx` : la hauteur glisse par `grid-template-rows` (0fr → 1fr, `--t-med`, `--ease`, entrée par
  `@starting-style`). Le contenu n'est monté qu'ouvert, glisse tel qu'il était à la fermeture puis est démonté ; fermé,
  il est `inert`. Il coupe ce qui déborde pendant la glissade seulement (menus et anneaux de focus libres une fois
  ouvert). Mouvement réduit : immédiat. Ouvert au premier rendu : rien ne bouge.
- Posé sur : les groupes de l'Inbox, l'Historique d'une entreprise, le détail d'un levier et les groupes des Leviers
  (dont « Suggestions »). **Pas au Pipeline** : `DESIGN.md` dit qu'il n'anime rien, son pli « À envoyer » s'ouvre d'un
  coup.
- Mesuré : repli d'un groupe de l'Inbox de 867 px à 0 en 190 ms, dépli de 0 à 867 px ; environ 1,5 ms de mise en page
  par clic ; mouvement réduit : la hauteur saute, rien ne glisse ; aucune erreur.
- Ne s'animent pas : les 17 `<details>` natifs (Journal et Texte de l'annonce de la fiche, entre autres). Les passer
  par `Fold` au cas par cas.

### Landing → app : le `preconnect` à poser dans le dépôt de la landing

Dans le dépôt de la landing (`kairo`, branche `landing-polish`), fichier
`mockups/codex-v2/hero-directions/build-publication.mjs`, fonction `head(key, p)`, **en premier élément du `<head>`**
de chaque page générée :

```html
<link rel="preconnect" href="https://app.kairocareer.app">
```

- Sans `crossorigin` : le clic ouvre une page (navigation), pas une requête CORS ; avec `crossorigin`, la connexion
  ouverte ne servirait pas.
- CSP de la landing inchangée. Puis `publish.sh`, comme d'habitude. Rien n'a été modifié dans ce dépôt ici.
- **Mesuré en prod réelle**, la balise injectée dans la landing servie (`scripts/perf/fluidite-preconnect.mjs`),
  dans un **vrai profil Chrome** : le contexte jetable de Playwright ne l'applique pas (vu dans la NetLog de Chrome).
  Médianes de 4 passes, 1,5 s sur la landing, pointeur 250 ms sur le lien vers `/login`, puis clic :

  | | Connexion | TTFB de `/login` | DOM prêt | Clic → titre de `/login` |
  |---|---|---|---|---|
  | sans | 112 ms | 186 ms | 646 ms | 892 ms |
  | avec | **0 ms** | **70 ms** | **456 ms** | **592 ms** |

  À 12 s sur la landing, la connexion préouverte sert encore (connexion 0 ms, TTFB 378 → 250 ms). Le temps jusqu'au
  titre y est bruité par la 3D de la landing rendue en logiciel (headless). Brut :
  `mesures/preconnect-landing-{1500ms,12s}.txt`.
- Précharger `/login` au survol en plus (Speculation Rules) : pas nécessaire. Le gros du gain est la connexion, et
  `/login` est rendue à chaque visite.

### Limites du tour 2

- **Écritures du serveur lui-même** (worker : notes, Courrier, jury, veille) : l'onglet ne les voit pas. Un écran
  peut les montrer avec jusqu'à 30 s de retard, ou au prochain retour sur l'onglet.
- **Retour arrière après une écriture** : la page gardée par Next s'affiche d'abord, puis elle est relue (un instant
  d'avant l'écriture, comme sur `main`, mais corrigé tout seul).
- `staleTimes.static` à 30 s ramène aussi la durée de vie d'un préchargement complet de 5 min à 30 s.
- Une lecture lancée en `POST` hors liste (l'export RPC des données) vide le cache pour rien : sans danger.
- Un pli fermé est démonté : son bouton garde `aria-controls` vers un élément absent (sans effet pour les lecteurs
  d'écran, `aria-expanded=false` suffit).
- **La première visite d'un écran** reste le serveur : ~0,5 s sur le banc, le plancher de la base Nano (§ Ce qui
  reste).

## Fichiers

- Tour 2 : `app/src/lib/{screen-cache,account-write,read-registry}.ts`, `app/src/components/shell/{screen-cache,
  nav-pending}.tsx`, `app/src/components/ui/fold.tsx`, `app/src/app/layout.tsx`, `app/next.config.ts`, les lectures
  converties (30 fichiers clients), `globals.css` (plis), tests `screen-cache` et `read-registry-usage`, banc
  `scripts/perf/fluidite-{clicks,entry,preconnect}.mjs`, mesures `mesures/tour2-*`, `mesures/preconnect-landing-*`.
- Code : `app/src/app/lecture/[nom]/route.ts`, `app/src/lib/{read,read-registry,same-origin,click}.ts`,
  `app/src/components/shell/{nav-pending,reveal-mark,sidebar,topbar}.tsx`, `app/src/lib/sidebar-client.ts`,
  `app/src/components/questions/{bank-facets,bank-url,space-bank,bank-frame,questions-page,space-nav}.tsx`,
  `app/src/components/inbox/use-inbox-view.ts`, `app/src/components/modal/offer-fiche.tsx`, les sections de Réglages et
  de Mon CV, `globals.css`, `aiapply.css`, `tokens.css`.
- Banc : `scripts/perf/fluidite-{bench.sh,clicks.mjs,entry.mjs,seed.sql}`, `scripts/opening/sim_gateway.mjs` (délai
  par requête).
- Doctrine : `DESIGN.md` § Motion (« Fluidité »), `docs/ABUSE-LIMITS.md` (`/lecture`).
