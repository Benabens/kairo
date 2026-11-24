# Fluidité de l'app — rapport (24/11/2026)

Verdict de départ (Ben, 24/11) : un flash au dépliage, l'Entraînement « ultra saccadé » d'une catégorie à l'autre, de la
latence de la landing à l'app et entre les écrans. Barre visée : une réponse visible en moins de 100 ms à chaque clic,
aucun saut ni écran figé, des transitions courtes (150-250 ms, `transform`/`opacity`, mouvement réduit respecté).

En une phrase : le plus gros du « saccadé » n'était pas du rendu lent mais des **clics que le routeur de Next jetait**.
Les catégories de l'Entraînement et les changements d'écran passaient par la file d'actions du routeur en même temps que
des lectures lancées au montage par des actions serveur. Les deux sont sortis de cette file. Ce qui reste lent, c'est le
serveur lui-même (pages `force-dynamic` sur une base Nano) : ce sont des décisions de produit ou d'infra, listées à la fin.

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

- **Le squelette à chaque changement d'écran (36/36)** et ~0,5 s par écran. Ce temps-là, c'est le serveur : les pages du
  shell sont `force-dynamic` et le cache client de Next garde 0 s par défaut les pages dynamiques. Chaque écran relit
  donc tout, avec plusieurs requêtes à 120 ms. Leviers, tous des décisions de Ben :
  - `experimental.staleTimes.dynamic: 30` : une revisite dans les 30 s serait instantanée, mais l'écran pourrait montrer
    des données vieilles de 30 s. Il faut d'abord vérifier chaque écriture optimiste qui compte sur une relecture.
  - Le préchargement complet au survol (`prefetch={true}`) : chaque survol coûte un rendu serveur complet, ce qui pèse
    sur la base Nano.
  - Une base hors de Nano : voir la note perf du 26/10, froid à 3-6,7 s. C'est le plancher de chaque écran.
- **Navigation pendant une écriture en vol.** Si l'on change de filtre ou d'écran pendant qu'une écriture (action
  serveur) est en cours, Next jette le résultat affiché de l'écriture et relit la page une fois. L'écriture elle-même
  est faite. C'est inhérent à la file de Next ; documenté dans `bank-url.tsx`.
- **Autres lectures au montage encore en actions**, sur des écrans moins fréquents : sondage de connexion Gmail,
  `line-chat`, `captureUrls` de l'espace d'entraînement, et le reste parmi la quarantaine de fichiers client qui
  utilisent des actions. Même traitement à appliquer au cas par cas, avec un test d'écran à chaque fois.
- **Hauteur animée des plis** (`<details>`, groupes de l'Inbox) : `DESIGN.md` interdit d'animer une propriété de mise
  en page. `interpolate-size` / `::details-content` le permettrait (Chrome, Safari récents), mais c'est une exception à
  la règle, donc une décision de design. En attendant, le contenu est là sans attente.
- **La colonne de la barre latérale s'anime encore en largeur** : toute la page est remise en page à chaque image du
  repli. Passer à une barre en surimpression (`transform`) changerait la mise en page du contenu : décision de design.
- **Squelettes de section** de Mon CV et Réglages : fidèles mais encore présents (lectures client au montage, désormais
  parallèles).
- **Landing → app** : `preconnect` et préchargement à ajouter dans le dépôt de la landing (n° 8).
- **View Transitions (React `<ViewTransition>`)** : dans Next 15.5, uniquement derrière `experimental.viewTransition`
  (désactivé par défaut, `config-shared.js`), qui fait passer toute l'app sur le React expérimental embarqué par Next
  (`compiled/react-experimental`). Ce n'est pas raisonnable en prod. Le besoin est couvert en CSS, conformément à
  `DESIGN.md` (motion en CSS seulement). La bibliothèque `motion` n'a pas été ajoutée pour la même raison.

## Fichiers

- Code : `app/src/app/lecture/[nom]/route.ts`, `app/src/lib/{read,read-registry,same-origin,click}.ts`,
  `app/src/components/shell/{nav-pending,reveal-mark,sidebar,topbar}.tsx`, `app/src/lib/sidebar-client.ts`,
  `app/src/components/questions/{bank-facets,bank-url,space-bank,bank-frame,questions-page,space-nav}.tsx`,
  `app/src/components/inbox/use-inbox-view.ts`, `app/src/components/modal/offer-fiche.tsx`, les sections de Réglages et
  de Mon CV, `globals.css`, `aiapply.css`, `tokens.css`.
- Banc : `scripts/perf/fluidite-{bench.sh,clicks.mjs,entry.mjs,seed.sql}`, `scripts/opening/sim_gateway.mjs` (délai
  par requête).
- Doctrine : `DESIGN.md` § Motion (« Fluidité »), `docs/ABUSE-LIMITS.md` (`/lecture`).
