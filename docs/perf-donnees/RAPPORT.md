# Chasse aux lenteurs, axe données et requêtes (27/11/2026)

Chantier `kperf-donnees`, branche `perf-donnees`, à la suite de la PR #192 (`docs/fluidite/RAPPORT.md`). Brief commun :
`~/.cowork-bridge/PROMPT-PERF-COMMUN.md`. **Aucune migration** : ce qui en demanderait une est en fin de rapport,
avec la requête et son plan.

## Comment c'est mesuré

- **Build de production** (`next build` puis `next start`) contre le banc local de la #192
  (`scripts/perf/fluidite-bench.sh`, ports propres à cette session : app 3131, Postgres 54577, PostgREST 54580/54581,
  faux Supabase 54582). Le faux Supabase ajoute **120 ms à chaque requête REST** : une « vague » de plus coûte donc
  environ 125 ms sur le banc. En production, un aller-retour Vercel → Supabase est plus court, mais la base Nano en
  ajoute à froid (voir `docs/perf-2610` et le mémo vitesse).
- **Nouveau banc `scripts/perf/donnees-screens.mjs`** (un seul navigateur headless). Pour chaque écran, il charge
  `/inbox` à neuf (cache des écrans vide), clique le lien de la barre latérale (la navigation de la vraie vie), puis
  attend l'écran fini : plus de squelette, et réseau calme depuis 600 ms. Il compte aussi des **chargements
  complets** (`doc …`) : le shell plus la page, pour les pages hors barre latérale.
- Il s'appuie sur la **trace du faux Supabase** (`scripts/opening/sim_gateway.mjs`), qui note maintenant pour
  chaque requête REST sa requête, son statut, ses octets, son heure de fin et son temps en base. Colonnes du banc :
  - **req** : requêtes PostgREST ;
  - **vagues** : profondeur de la chaîne. Une requête partie après la fin d'une autre est une vague de plus ;
  - **ko** : octets reçus ;
  - **base** : première requête partie → dernière finie ;
  - **fini** : du clic à l'écran fini ;
  - **sk** : squelette encore là 50 ms après l'adresse.

  On retient la **médiane de 3 passes**. Les relevés bruts sont dans `docs/perf-donnees/mesures/`, avec le détail
  de chaque requête de la dernière passe dans les `.json`.
- **Comparaison honnête** : « avant » tourne sur un build compilé à 11:34, avant la première correction (11:39) ;
  « après » sur le build final. Les deux viennent de la même base et du même banc.
- **`fini` est bruité** : il bouge de ±150 ms d'une série à l'autre, même sur des écrans que rien n'a touchés
  (`/pipeline` 405 → 280). Ce qui prouve une correction, ce sont **vagues** et **base**, qui sont déterministes.
- **SQL** : `EXPLAIN (ANALYZE, BUFFERS)`, plus `auto_explain` (plans imbriqués) sous le rôle `authenticated`, avec
  les claims JWT du propriétaire, jamais en service_role. Base utilisée : une copie du banc grossie à **30 000
  offres** notées pour le compte (`opportunity`, `opportunity_user`) et 400 candidatures. Base jetable, supprimée en
  fin de chantier.

## Problèmes, par gravité ressentie

| # | Écran | Symptôme | Cause prouvée | Correction | Avant → après (banc) |
|---|---|---|---|---|---|
| 1 | **Réglages** | 6 vagues ; les sections arrivent l'une après l'autre (squelettes en cascade) | 4 sections lisaient au montage, après la page : santé (sentinelle), compteur de lancement, stats Candidater, écritures MCP. Chaque lecture propriétaire faisait `isOwner` **puis** sa requête. Chaque appel du copilote faisait `copilot_session_revoked` **puis** `kairo_has_access` **puis** ses données. Les attestations faisaient leur semis **puis** leur lecture. | Les 4 lectures sont préchargées par la page serveur (`useTakePreload`, comme les autres sections). `isOwner` part avec la requête qu'il garde. `accountOf` pose les deux questions ensemble, et l'ordre des refus ne change pas (révoquée → 401, puis abonnement → 402). Le semis des attestations et la lecture partent ensemble, la lecture n'est refaite que si le semis vient d'écrire. | **6 → 2 vagues**, base 747 → 338 ms, fini 938 → 420 ms |
| 2 | **Mon CV** | Squelette, puis les lignes et le jury arrivent environ 0,5 s après le clic | Les 8 lectures (lignes, jury, CV adaptés) partaient au **montage du client** (t = 501 ms dans la trace), donc après l'arrivée de la page | La page serveur lance `loadCv()`, `loadReview()` et `adaptationsListAction()` dès la requête, et l'écran les prend une fois (`useCv(preload)`, `JuryBlock preload`). Un échec rebascule sur `read()`. | **2 → 1 vague**, base 260 → 124 ms, fini 606 → 260 ms |
| 3 | **Tout chargement du shell** (première ouverture, rechargement) | Pastille du Courrier et carte « e-mails à vérifier » d'Aujourd'hui en retard d'environ 0,3 s | Les leviers du shell étaient lus **après** `shell_bundle` (vague 2). La pastille du Courrier (`mail_gmail`, `mail_message`, `mail_gmail_slots`) était lue au montage du `MailAttentionProvider` (vague 3). | Les leviers partent avec la lecture groupée, et la pastille avec le layout, sans être attendue (prise par `takeOnce`, relue si l'aperçu échoue ; un `router.refresh()` la remet à jour) | **3 → 1 vague**, base 549 → 156 ms |
| 4 | **Chemins** (`/reseau/chemins?entreprise=…`) | 6 vagues avant les chemins ; colonne de côté tardive | La colonne de côté (`loadChemins`) lisait le Réseau **puis** les liens à soi, et le profil candidat après. La recherche (`readPathInput`) attendait le Réseau pour lire `reseau_company_keys` **puis** `self_tie`. La colonne partait au montage. | La colonne est préchargée par la page serveur. `self_tie` est lu avec le Réseau et nommé après coup (`readSelfTieRows` + `labelSelfTies`). Les clés de l'entreprise partent avec le Réseau. | **6 → 4 vagues**, base 900 → 766 ms |
| 5 | **Aujourd'hui** | Un rappel de préparation arrive dans « À faire » environ 0,4 s après l'écran | `prep_plan` était lu au montage de l'agenda (vague 2, t = 603 ms) | Aujourd'hui et Échéances lancent `fetchPrepReminders()` dès la requête, et l'agenda adopte la lecture (même TTL de 60 s, même purge `forgetPrepReminders`) | **2 → 1 vague**, base 492 → 139 ms, fini 695 → 221 ms |
| 6 | **Séance d'entraînement** (`/entrainement/serie`) | 5 vagues | Les cibles de la séance (`fetchTargets`) attendaient la banque. Dans `readTargets`, `interview` et `application` étaient lus en série. | Banque, paramètres et cibles en `Promise.all` ; `interview` ∥ `application` | **5 → 3 vagues**, base 629 → 375 ms |
| 7 | **Fiche d'une question** (`/entrainement/questions/<id>`) | 3 vagues | Les réponses (`fetchAnswers`) attendaient la banque | Paramètres, banque et réponses ensemble | **3 → 1 vague**, base 512 → 127 ms |
| 8 | **Leviers › Vues en vrai** | 63 Ko lus pour afficher les passages | La page lisait **toute la banque** (8 lectures, dont `interview_exercise` à 46,9 Ko) pour n'en garder que les passages | `readPassages` ne lit que `training_review` (la banque seulement en démo, sans Supabase) | **15 → 8 req**, **63 → 7 Ko**, 3 → 1 vague |
| 9 | **Pipeline** (dossiers officiels de la file) | Une vague de plus à l'ouverture d'une carte de la file | `fetchQueueFacts` lisait les candidatures des offres **après** caps et expiries ; dans `officialTargets`, `application_official_form` puis `my_opportunity` en série | Les candidatures partent dans le premier `Promise.all` ; les deux lectures d'`officialTargets` ensemble | 1 aller-retour de moins par carte (code, non isolé par le banc) |

Rien de tout cela ne change le produit : mêmes données, mêmes refus, mêmes messages, aucune ligne écrite en plus.
Toutes les gardes de l'app restent, et leurs équivalents en base aussi :
- `apply_platform_stats` (093) et `launch_stats` (191/210) lèvent 42501 pour un autre compte ;
- la RLS de `sentinel_run` ne lui montre rien.

Une garde en parallèle ne rend donc jamais rien à un non-propriétaire.

### Tests qui empêchent le retour

`app/src/lib/__tests__/screen-preload-usage.test.mts` (12 cas, dans `npm test`) vérifie :
- que chaque section de Réglages qui lit au montage prend sa lecture préchargée ; seule exception déclarée, le
  profil Candidater, dont les réponses sensibles déchiffrées ne vont pas dans le HTML ;
- que la page de Réglages lance **toutes** les clés de `SettingsPreload` et que chaque clé est prise ;
- que Mon CV, Chemins, la pastille du Courrier, les leviers du shell, Aujourd'hui et Échéances reçoivent leur
  préchargement ;
- que les liens à soi de Chemins partent avec le Réseau ;
- que `fetchApplyStats`, `fetchLaunchStats` et `fetchSentinelRuns` lancent `isOwner` dans le même `Promise.all`
  que leur lecture ;
- que `accountOf` (copilote) pose révocation et abonnement ensemble ;
- que `takeOnce` rend une vraie promesse d'un thenable de React, puis plus rien, et que chaque écran préchargé
  l'utilise.

Vérifications finales : `tsc --noEmit` ✓, `eslint src` ✓ (0 erreur, 1 avertissement antérieur dans
`lib/training/items.ts`), `npm test` ✓ (1 526 tests après rebase sur main, 0 échec, 8 sautés comme sur main), `next build` ✓.

### Une lecture de page n'est prise qu'une fois (`takeOnce`)

Les écrans qui reçoivent une lecture de la page serveur la prennent par `takeOnce` (`lib/read.ts`). Elle n'est
servie qu'une fois dans tout le navigateur : un composant remonté ou un écran repris du cache des écrans (30 s) la
**relit**, comme avant ce chantier. La fraîcheur ne change donc pas. Cas concrets :
- le bloc du jury, remonté après un CV collé, relit la revue au lieu de remontrer celle du chargement ;
- un retour sur Aujourd'hui dans les 30 s ne réutilise pas les rappels déjà servis, même après
  `forgetPrepReminders`.

`takeOnce` refait aussi une vraie promesse du « thenable » de React. Sans cette conversion, `.catch` appelé dessus
rend `undefined` (React 19.1). La revue l'a trouvé dans la première version de l'agenda :
`TypeError` au chargement d'Aujourd'hui. Le banc compte maintenant les erreurs de page : **0** sur les 3 passes
finales, chargements complets de `/`, `/echeances` et `/cv` compris.

## Revue du diff (mp-code-review, deux axes)

Corrigé après la revue :
- le thenable de React dans `adoptPrep` (bloquant) ;
- les préchargements repris par un composant remonté, d'où `takeOnce` ;
- `readPathInput` : sur une base sans la 148, la recherche répond « indisponible » même si une autre lecture
  échoue, et aucune promesse n'est rejetée sans suite ;
- le paramètre `read` d'`officialOf` renommé `applications`.

Gardé, avec la raison :
- La garde `isOwner` de la page Réglages : voir plus bas.
- `serverSupabase`/`isOwner` appelés dans deux pages, Réglages et Vues en vrai. Passer par une action serveur
  ajouterait un point d'entrée public pour une lecture interne à la page.
- `readPassages` ne refait pas le test `exercises === spaced` de la banque. `training_review` et les colonnes
  `space` viennent de la même migration (221) : la table lisible implique les colonnes, le résultat est le même.
- Les tests de garde vérifient la forme du code (comme `read-registry-usage.test.mts`). Ils casseront à un
  reformatage, c'est le prix d'une garde statique. `takeOnce` a, lui, un vrai test de comportement.
- Aucune garde pour les `Promise.all` parallélisés dans les lectures serveur (`readTargets`, `officialTargets`,
  `fetchQueueFacts`, fiche question, séance). Une regex sur chaque fonction serait fragile pour un gain faible.
  La garde générique utile serait une mesure de vagues par écran en CI, sur le banc.

## Ce qui reste, et pourquoi

**À corriger par une migration** (Cowork, pas ici).

1. **`inbox_view`, première page de l'Inbox** : 105 à 167 ms en base pour 30 000 offres notées, contre ~18 ms pour
   `inbox_page` (pages suivantes). Le plan imbriqué (`auto_explain`, dernière définition dans `211_lab_contact.sql`)
   montre que toute la boîte est matérialisée, triée et agrégée pour rendre 40 lignes :

   ```
   CTE live    Seq Scan on opportunity                 rows=29680  7,7 ms   (estimé 6 902 : plan générique)
   CTE box     Hash Right Join                         rows=29680  41 ms
   CTE flagged WindowAgg <- Sort <- CTE Scan on box    rows=29680  76 → 83 ms
   (stats)     WindowAgg sur flagged                   rows=10204  ~7 ms
   + inbox_standing (199 → 209 → 201) imbriqué          24 à 30 ms pour 40 ids
   total                                                162 ms
   ```

   Aucun index ne règle ça : c'est un agrégat sur toute la boîte (compteurs par palier, facettes), pas une
   recherche. Proposition : rendre les 40 lignes par le chemin rapide d'`inbox_page`, et calculer facettes et
   compteurs dans une seconde RPC `inbox_facets`, appelée **en même temps** par le client (même vague). La liste
   arrive alors en ~20 ms de base, et les compteurs les suivent sans retarder l'affichage. Seconde piste, moins
   invasive : un plan figé pour `live` (`set plan_cache_mode = force_custom_plan` sur la fonction), car l'estimation
   à 6 902 lignes au lieu de 29 680 choisit des tris en mémoire trop petits. À mesurer sur la base Nano avant de
   choisir.
2. **`inbox_standing`** : 24 à 30 ms à chaque page, même pour 40 ids, car sa CTE `app` relit **toutes** les
   candidatures du compte avant de filtrer. Proposition : restreindre `app` aux entreprises (clé de groupe) des
   `p_ids` avant l'agrégat. Gain attendu : à quelques ms, à confirmer par `EXPLAIN` après réécriture.
3. **`shell_bundle`** : 24 à 30 ms à 30 000 offres. La sous-requête corrélée suspectée ne coûte que 403 boucles
   d'index (~1,4 ms). **Rien à faire.**

**Laissé tel quel volontairement.**

- **Réglages, 2 vagues restantes** :
  - Les appels du copilote (paires, réponses, attestations) passent par l'API du copilote, qui vérifie la session
    avant de lire les données. Lancer les données en même temps lirait pour une session peut-être révoquée : non.
  - Les stats propriétaire attendent la garde `isOwner` de la page. Sans elle, chaque compte ouvrant Réglages
    déclencherait 3 RPC refusées (42501), soit du bruit dans les journaux de la base, pour 125 ms gagnées par le
    seul propriétaire, sur des sections en bas de page.
- **Chemins, 4 vagues** : la recherche passe d'abord par `rate_limit_hit`. Lancer les lectures en même temps
  ferait lire pour une recherche refusée, ce qui contourne la limite. Le carnet (`reseau_carnet_at`) dépend des clés
  lues dans la vague d'avant.
- **`person_link select("*")`** (Chemins, F11 du plan, abandonné) : le commentaire dit qu'il tolère une colonne absente avant la 145.
  Nommer les colonnes casserait une base en retard.
- **Liste de la banque d'entraînement** (`EXERCISE_COLS`, 46,9 Ko) : la liste montre énoncé et règles, c'est un
  choix produit (filtres côté client, #192).
- **`readOrganizationNames`** (Pipeline, Entreprises) : il lit jusqu'à 5 000 organisations et 5 000 alias pour ne
  garder que les organisations à plusieurs noms. **Non mesuré à volume** : le Réseau du banc est petit. Piste sans
  risque pour plus tard : une RPC qui ne rend que les organisations ayant un alias (migration).
- **`serverSpace()` sans `cache()`** (F12 du plan, abandonné) : une lecture de cookie, coût négligeable.
- **`sk` 3/3 sur Pipeline et Courrier** (1/3 avant) : rien n'a changé dans leurs données (mêmes requêtes, une vague,
  même base). C'est le `loading.tsx` du segment, vu ou non selon le temps de l'aller-retour RSC à 50 ms près :
  du bruit du banc, pas une régression (voir « Pour les autres axes »).
- **Recherche du menu de commandes** : 180 ms d'anti-rebond + garde de séquence. Correct, rien à faire.
- **Courrier** : déjà en parallèle.

## Pour les autres axes

- **kperf-chargement** :
  - `sk` reste à 3/3 sur la plupart des écrans de la barre latérale. C'est le `loading.tsx` du segment, montré
    pendant l'aller-retour RSC (≥ 125 ms sur le banc), même quand les données sont déjà là : le préchargement au
    survol (#192) ne le couvre pas pour un clic sans survol (le banc déplace la souris hors des liens exprès).
  - Le chargement complet `/inbox` met encore ~530 ms à « fini » pour une seule vague de base de 149 ms : le reste
    est du rendu et du JavaScript.
- **kperf-interactions** :
  - `components/questions/question-fiche.tsx:87,99,115` fait `router.refresh()` après `grade`, `move` et `mark`.
    Chaque clic relance le rendu serveur de la fiche (banque et réponses relues, 16 requêtes) alors que l'état
    local est déjà à jour.

## Fichiers

- Banc : `scripts/perf/donnees-screens.mjs` ; trace enrichie dans `scripts/opening/sim_gateway.mjs`.
- Relevés : `docs/perf-donnees/mesures/donnees-{avant,apres}.{txt,json}` (« après » = build final, avec les
  chargements complets de `/`, `/echeances` et `/cv` en plus).
- Plans SQL bruts : `docs/perf-donnees/mesures/explain-shell-inbox.txt` (auto_explain imbriqué) et
  `explain-timing.sql` (le script de chronométrage).
- Plan et état : `docs/plans/perf-donnees.md`.
