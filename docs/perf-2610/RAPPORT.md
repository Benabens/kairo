# Vitesse — « l'app est méga méga lente » (26/10/2026)

Chantier `perf-2610` (brief de Cowork du 26/10, après la mise en prod de la DA « AIApply », PR #84 + #94).
Branche `perf-2610`, **migration 190 écrite et testée en local, NON appliquée** (à appliquer par Cowork, voir § 5).
Rien n'est fusionné ni déployé. Référence d'avant : `docs/perf-2026-10.md` (01/10).

## 1. Verdict

**La refonte n'y est pour rien.** La lenteur vient de la base et du nombre de requêtes par page, et elle
était déjà là avant #84 :

- journaux Supabase du 25/10 (déploiement du 22/10, `d9f9d4ab`) : `inbox_counts` à 2,5 s à 17 h, 5,4-6,2 s
  à 21 h ; du 26/10 à 12:01 et 12:35 (déploiements `8b3efe2e` / `59b28b39`, avant la refonte) : 3,6-4,3 s ;
- ce que la refonte a ajouté (`next build` de `560d63e9` contre `3243c25e`) : **+0 à 6 kB** de JS par route,
  **+25 Ko** de CSS (`aiapply.css`), la police Outfit (85 Ko préchargés, servis du cache, **CLS 0**) ;
  aucune lecture de données en plus (`lib/data*.ts` inchangés par #84).

Ce qui pèse, par ordre de gravité, sur l'instance Supabase **Micro** (2 vCPU partagés entre Postgres,
PostgREST et Kong ; `work_mem` 2 Mo ; délai de 8 s du rôle `authenticated`) :

1. **~30 requêtes PostgREST simultanées à chaque chargement complet** (shell : 21 lectures en 2 vagues ;
   Réseau : 10 en 2 vagues ; garde du paywall ; + celles de la page). Après une pause, PostgREST rouvre des
   connexions froides : **20 lectures triviales en parallèle = 1 199 ms à froid, 165 ms à chaud** ; le layout
   entier = **8 275 ms à froid** (90 s de pause) contre 2 606 ms à chaud. C'est le scénario réel de Ben :
   un chargement après avoir lu une offre.
2. **`reseau_network_opportunities`** sur le chemin critique de CHAQUE page : la clé d'entreprise (unaccent
   + 2 regexp) recalculée pour tout le catalogue (32 778 offres, contre 20 144 le 01/10) pour 5 alias ;
   335 ms seule, **1,1 à 8,2 s** sous la charge d'un chargement ; suivie d'une 2e vague (4 à 8 lectures
   `my_opportunity` par paquets d'identifiants).
3. **Les dossiers de candidature dans chaque page** (compte de Ben) : 36 dossiers, 730 Ko bruts, ~1,1 Mo
   échappés dans le HTML ; la lecture `application` passe de 697 à 1 969 ms avec eux (banc, médianes de 9).
4. `inbox_view` déborde sur disque (~9 Mo de fichiers temporaires par appel) ; une requête a dépassé le
   délai de 8 s le 26/10 à 14:14:16 (journal Postgres : `canceling statement due to statement timeout`).
5. Middleware : `kairo_has_access` en série avant chaque requête, préchargements de Next compris (6 à 7 par
   page) et pages légales / d'aide.

## 2. Mesures AVANT (prod, 26/10, session de Ben, déploiement `3243c25e`)

### Écrans (Chrome de Ben, navigation complète ; deux séries, à froid puis à chaud)

| Écran | Document complet | 1er affichage (FCP) | LCP | HTML (transféré) |
|---|---|---|---|---|
| Aujourd'hui `/` | 4,25 s · 2,59 s | 2,10 s | 3,01 s | 1 891 Ko (209 Ko) |
| Inbox | 2,90 s · 2,51 s | 2,06 s | 3,00 s | 2 106 Ko (227 Ko) |
| Pipeline | 6,75 s · 4,71 s | 4,30-4,86 s | 5,74-9,35 s | 1 885 Ko (203 Ko) |
| Entreprises | 1,72 s · 2,03 s | 1,81 s | 1,81 s | 1 806 Ko (198 Ko) |
| Courrier | 1,55 s · 2,04 s | 1,75 s | 1,75 s | 1 857 Ko (208 Ko) |
| Réglages | 1,71 s · 2,57 s | 2,35 s | 2,62 s | 1 778 Ko (201 Ko) |
| Fiche `/offres/<id>` | 7,97 s | 8,20 s | 8,20 s | 1 722 Ko (193 Ko) |

Le premier affichage attend le document : le layout ne rend rien avant que toutes ses lectures aient
répondu. JS des routes : 236-281 kB (First Load, `next build`), 1,2 Mo décodés, servis du cache ; une seule
tâche longue au chargement (154 ms) : le navigateur n'est pas le goulot.

Navigation entre écrans : 0,2 à 0,5 s par écran (le layout n'est pas relu) ; une fois observée, une
navigation Pipeline → Entreprises a relu tout le shell (23 requêtes). Chaque page lance 6 à 7
préchargements, chacun 1,4 à 3,3 s côté serveur, chacun avec sa question au paywall.

### Base (journaux Supabase, 26/10 10:00-15:30 UTC, requêtes de l'app)

| RPC / table | Appels | Médiane | p95 | Max |
|---|---|---|---|---|
| `rpc/reseau_network_opportunities` | 21 | 1 940 ms | 6 301 ms | 8 161 ms |
| `rpc/inbox_counts` | 21 | 1 580 ms | 5 103 ms | 6 850 ms |
| `rpc/inbox_view` | 17 | 904 ms | 5 519 ms | 9 572 ms |
| `application` (+ dossiers) | 24 | 455 ms | 992 ms | 3 548 ms |
| `my_opportunity` | 257 | 98 ms | 975 ms | 3 388 ms |

### En base, isolé (prod, `EXPLAIN ANALYZE`, rôle `authenticated`, claims de ~1 Ko, à chaud)

| Requête | Avant | Après (190) |
|---|---|---|
| `reseau_network_opportunities` | 335 ms (1 370 ms en jointure naïve sous RLS) | **29 ms** (sonde de l'index, 444 pages lues) |
| tout le shell (21 lectures) | 21 requêtes PostgREST | **`shell_bundle` : 120 ms**, une instruction (2,5 s sur une connexion froide) |
| `inbox_view` (vue par défaut, 160 lignes) | 186 ms, 9 Mo de temporaires | **165 ms**, aucun temporaire |
| `inbox_counts` | 54-60 ms (4,4 s pour les 5 premiers appels d'une connexion froide) | inchangé, lu dans `shell_bundle` |

### Banc local → prod (`scripts/perf/measure-shell.mts`, vraie session du propriétaire, sous la RLS)

| Lecture | Requêtes | Vagues | Médiane (5) | Charge vers le navigateur |
|---|---|---|---|---|
| layout du shell (bootstrap + Réseau + accès) | 32 | 2 | 1 688 ms | 1 316 Ko (candidatures 804, Réseau 302) |
| même chose après 90 s de pause | 32 | 2 | **8 275 ms** (puis 2 606 à chaud) | — |
| Aujourd'hui (tranche) | 4 | 2 | 905 ms | 109 Ko |
| Inbox (vue servie) | 1 | 1 | 886 ms | 113 Ko |

## 3. Ce qui change

### Base — migration 190 (`supabase/migrations/190_perf_shell.sql`, additive, retour arrière fourni)

- **`reseau_network_opportunities()`** : même signature, mêmes lignes, mêmes droits. On part des alias du
  compte et on sonde un index sur la clé de chaque offre (`opportunity_company_key_all_idx`, sur
  `public.company_key(company)`, la fonction IMMUTABLE de la 152 au même corps que la clé du Réseau). La RLS
  empêche l'index de servir sous le rôle de l'appelant (fonction non « leakproof ») : une aide
  `security definer`, `reseau_network_hits()`, ne rend que des identifiants, pour SES alias, avec la règle de
  lecture du catalogue (`opportunity_read`) et le paywall ; la fonction publique relit chaque offre sous la
  RLS. Égalité de clé seulement, jamais de ressemblance.
- **`shell_bundle(p_last_visit)`** et **`reseau_bundle()`** : le shell et son Réseau (hors fiches de
  contact, lues comme avant) en DEUX lectures au lieu de ~30 — exactement les lignes des lectures
  remplacées (mêmes colonnes, filtres, tris, bornes), aux droits et sous la RLS de l'appelant. L'app les
  passe aux mêmes fonctions d'analyse.
- `inbox_view` : `work_mem` 16 Mo pour ses tris.
- `cv_line.proposal_error` admet `paywall` (point 4).

### App

- `lib/data.ts` : `supabaseBootstrapData` = une collecte (`readShellBundle`, sinon l'ancien chemin
  `collectShellReads`) + un assemblage commun. Repli intégral et silencieux si la fonction manque (mémorisé
  10 min par processus, pour ne pas la redemander à chaque rendu avant la 190) ou échoue ; un jeton refusé
  lève comme avant (réessais, décalage d'horloge, purge inchangés).
- `lib/data-server.ts` : la lecture groupée est faite UNE fois par requête (`cache`) et partagée avec la garde
  du paywall du layout (plus de `kairo_has_access` en double).
- `lib/reseau/server.ts` : `readNetwork` passe par `reseau_bundle` (+ les fiches), repli sur l'ancien chemin.
- Sans la 190 aussi : les offres retirées et les délais des cartes sont lus dans la première vague (jointure
  sur les candidatures, mêmes lignes que par identifiants — vérifié en prod : 10 et 6 lignes identiques) ;
  Aujourd'hui lit ses échéances sans les offres retirées en une requête (2 requêtes en 1 vague au lieu de 4 en
  2) ; `/offres/<id>` lit l'offre et son expiration ensemble (1 requête au lieu de 2 en série).
- Middleware : plus de question au paywall pour les adresses ouvertes sans abonnement ni pour les
  préchargements de Next ; toute navigation et toute action serveur la posent toujours.
- **Aujourd'hui s'hydratait de travers à chaque ouverture** (préexistant, vu aussi sur main) : le shell
  s'hydrate avant la page (frontière de chargement) et son effet versait les offres du Réseau dans le store ;
  la page voyait alors une tâche « Postuler ou ignorer » de plus que le rendu serveur (33 contre 32) →
  « Hydration failed », React jetait le HTML et refaisait l'arbre côté client. Les offres du Réseau sont
  maintenant versées à l'initialisation du store Réseau, au serveur comme au navigateur
  (`lib/reseau/store.tsx`) : plus d'erreur, même écran.

### Point 4 — « Réservé à l'abonnement Pro » (Courrier, Mon CV)

- Mon CV : le worker rangeait « pas d'abonnement » (`NoSubscription`, sous-classe de `QuotaExceeded`) dans
  « quota » → la ligne disait « Quota du mois atteint ». Il écrit désormais `paywall` (repli `closed` si la
  base n'a pas la 190) ; l'écran dit « Réservé à l'abonnement Pro : les propositions de fiche en font partie »
  (statut de la ligne, badge, refus de la demande).
- Courrier : la connexion Gmail refusée faute d'abonnement dit « Réservé à l'abonnement Pro : la connexion
  Gmail en fait partie. » (`CONNECT_RESULT.paywall`).
- Le libellé vit à un seul endroit : `PRO_ONLY` (`lib/paywall.ts`).

## 4. Mesures APRÈS

| | Avant | Après, sans la 190 (code seul) | Après, avec la 190 |
|---|---|---|---|
| Requêtes Supabase du layout | 32, en 2 vagues | 30 (shell en 1 vague, Réseau en 2) | **3**, en 1 vague |
| Lecture la plus lente du layout (prod) | `reseau_network_opportunities` 1,1-8,2 s | idem | `shell_bundle` 120 ms à chaud (mesuré) |
| Aujourd'hui (page) | 4 requêtes, 2 vagues | **2 requêtes, 1 vague** | idem |
| `/offres/<id>` (page) | 2 requêtes en série | **1** | idem |
| Questions au paywall par chargement | 1 + 1 par préchargement (6-7) + 1 (layout) | **1** + 1 (layout) | **1** (layout : lue avec le shell) |
| Débord temporaire d'`inbox_view` | ~9 Mo / appel | idem | **0** |

Ce qui n'a PAS pu être mesuré de bout en bout : un chargement complet en prod avec la 190 (la base de prod
n'a pas les fonctions ; la règle interdit de les y créer hors Cowork). Estimation à partir des composantes
mesurées : document complet ~0,4-0,7 s à chaud (contre 1,7-4,7 s), ~1-1,5 s après une pause (contre 4-8 s),
le gros du reste étant la sérialisation de la page (1,3 Mo pour Ben, dossiers compris). **À re-mesurer après
le déploiement** avec le même relevé (§ 6).

Vu pendant les vérifications (26/10, 15:45 UTC) : avec deux serveurs de dev locaux qui chargeaient des
pages l'une après l'autre, la base de prod a coupé `inbox_counts` et `reseau_network_opportunities` au délai
de 8 s — **500 sur main comme sur la branche** (la 190 n'est pas en prod, les deux suivent l'ancien chemin).
Deux chargements simultanés suffisent à saturer l'instance avec l'ancien chemin.

### Vérifications (toutes en local, CI GitHub non utilisée)

- App : `tsc` ✓, `eslint` ✓ (1 avertissement préexistant, `public/practice/python-worker.js`), `npm test`
  (1 158 tests, dont le différentiel SQL de l'Inbox) ✓, `next build --turbopack` ✓ ; à constructeur égal
  (webpack), JS par route identique à main (`/courrier` +1 kB).
- REST (PostgREST 16.4 local, base `kairo_rest`) : les 9 suites de l'app (49 tests, dont le témoin
  `shell-bundle-rest.test.mts` : photo du shell et du Réseau identiques par les deux chemins, pour le
  propriétaire et un autre compte) ✓ ; les 7 suites du scraper (50 tests) ✓.
- SQL : `tests/test_perf_shell_db.py` (différentiel 032 ↔ 190 sur 4 mondes tirés au sort, sources réservées,
  offres privées, paywall, index, retour arrière + rejeu) ✓ ; suite complète du scraper ✓ (2 787 tests, base neuve avec toutes les migrations de main + la 190).
- Middleware : `paywall-middleware.test.mts` (5 cas) ✓.
- Écrans (`scripts/perf/same-screens.mts`) : main (`3243c25e`) et la branche côte à côte, serveurs de dev en
  bypass (vraie session du propriétaire, données de prod, ancien chemin faute de 190), 9 écrans × 1440 et
  390 px : **texte visible identique** sur deux passes au calme (la 3e a pris les deux 500 ci-dessus, un de
  chaque côté) ; captures dans le dossier de la session.

## 5. Pour Cowork

1. Appliquer la **190** en prod (`supabase db push` / `apply_migration`) — AVANT ou APRÈS le déploiement,
   l'app tourne dans les deux cas (repli). Vérifier après : `select to_regprocedure('public.shell_bundle(timestamptz)')`
   non nul, `reseau_network_opportunities()` du compte de Ben = 318 lignes (comme avant).
2. Déployer l'app (autodeploy après fusion). Railway (`kairo-llm-worker`) suit main : le worker écrit
   `paywall` sur une ligne de Mon CV d'un compte sans abonnement (repli `closed` sans la 190).
3. Re-mesurer (§ 6) et me renvoyer les chiffres.

## 6. Re-mesurer

- Écrans, dans un onglet connecté (Chrome de Ben), après chaque navigation complète :
  `performance.getEntriesByType('navigation')[0].responseEnd`, FCP, LCP (code du relevé dans l'historique
  de la session ; même logique que § 2).
- Base : `scripts/perf/measure-shell.mts` (vraie session, sous la RLS ; `froid 90` pour le cas après une
  pause), journaux Supabase (`edge_logs`, `response.origin_time` par chemin).

## 7. Reste à faire (pas dans cette PR)

- **Les dossiers hors du shell** (compte de Ben : 804 Ko sur 1 316 Ko de charge, ~1,1 Mo du HTML de chaque
  page) : les charger à l'ouverture de la fiche. Demande de revoir l'écriture d'une candidature (le client
  renvoie aujourd'hui le dossier entier à chaque déplacement de carte, et `application_save` remet le
  dossier à vide si la clé manque) : un chantier à part, avec ses tests de non-perte.
- Le shell qui s'affiche avant ses données (streaming) : aujourd'hui rien ne s'affiche avant la fin du
  layout.
- Réglages : 5 actions serveur au montage, exécutées une par une par Next (audit du 18/10) ; Pipeline :
  la somme de la file « À envoyer » arrive après (LCP 5,7 s).
- Si la base reste lente après la 190 : instance plus grosse que Micro (décision et coût : Ben).
- La prod se construit avec Turbopack (`next build --turbopack`) : ~50 kB de JS de plus par route que
  webpack (route `/` : 354 kB contre 265 kB, CSS compris) ; à évaluer à part (le JS est en cache, ce n'est
  pas le goulot d'aujourd'hui).
- Script `scripts/perf/e2e-inbox.mts` périmé depuis la 036 (il lit `opportunity.score`) : à réécrire sur
  `my_opportunity`.
