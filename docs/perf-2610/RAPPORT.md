# Vitesse — « l'app est méga méga lente » (26/10/2026)

Chantier `perf-2610` (brief de Cowork du 26/10, après la mise en prod de la DA « AIApply », PR #84 + #94).
Branche `perf-2610` → **PR #100, fusionnée et déployée le 26/10 (prod `972e92a0` à 16:42 UTC) ; migration 190
appliquée par Cowork (16:06 UTC)**. Re-mesure en prod : § 8. Référence d'avant : `docs/perf-2026-10.md` (01/10).

## 1. Verdict

**La refonte n'y est pour rien.** La lenteur vient de la base et du nombre de requêtes par page, et elle
était déjà là avant #84 :

- journaux Supabase du 25/10 (déploiement du 22/10, `d9f9d4ab`) : `inbox_counts` à 2,5 s à 17 h, 5,4-6,2 s
  à 21 h ; du 26/10 à 12:01 et 12:35 (déploiements `8b3efe2e` / `59b28b39`, avant la refonte) : 3,6-4,3 s ;
- ce que la refonte a ajouté (`next build` de `560d63e9` contre `3243c25e`) : **+0 à 6 kB** de JS par route,
  **+25 Ko** de CSS (`aiapply.css`), la police Outfit (85 Ko préchargés, servis du cache, **CLS 0**) ;
  aucune lecture de données en plus (`lib/data*.ts` inchangés par #84).

Ce qui pèse, par ordre de gravité, sur l'instance Supabase — **Nano, plan Free** (454 Mo de RAM mesurés,
CPU partagé entre Postgres, PostgREST, Kong… ; `work_mem` 2 Mo ; délai de 8 s du rôle `authenticated`).
Ce rapport disait « Micro » jusqu'au § 8 : c'était faux, voir § 8.3 :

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

*(Estimations d'avant le déploiement ; les mesures réelles en prod sont au § 8.)*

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

*Fait le 26/10 : 190 appliquée (16:06 UTC), #100 fusionnée et déployée, re-mesure au § 8.*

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
- Instance Supabase : voir § 8.3 (recommandation chiffrée).
- La prod se construit avec Turbopack (`next build --turbopack`) : ~50 kB de JS de plus par route que
  webpack (route `/` : 354 kB contre 265 kB, CSS compris) ; à évaluer à part (le JS est en cache, ce n'est
  pas le goulot d'aujourd'hui).
- Script `scripts/perf/e2e-inbox.mts` périmé depuis la 036 (il lit `opportunity.score`) : à réécrire sur
  `my_opportunity`.

## 8. Après la mise en prod (re-mesure du 26/10 au soir)

Prod `972e92a0` (#100 + #88 + #101), migration 190 appliquée et vérifiée (`shell_bundle`, `reseau_bundle`,
`reseau_network_hits`, index complet présent et index partiel retiré, `inbox_view` à `work_mem=16MB`). Mêmes
conditions qu'au § 2 : Chrome de Ben, sa session, rôle `authenticated`. Chaque écran mesuré **à froid** (après
95 s sans aucune requête de ma part) puis **à chaud** (aussitôt après), le 26/10 entre 18:59 et 19:14 UTC.

### 8.1 Écrans (document complet · LCP)

| Écran | Avant (§ 2) | Après, à froid | Après, à chaud |
|---|---|---|---|
| Aujourd'hui `/` | 4,25 s · 2,59 s (LCP 3,01) | 3,06 s · LCP 3,26 | **1,38 s · LCP 1,92** |
| Inbox | 2,90 s · 2,51 s (LCP 3,00) | 6,70 s · LCP 7,20 | 2,56 s · LCP 3,00 |
| Pipeline | 6,75 s · 4,71 s (LCP 9,35 · 5,74) | 4,48 s · LCP 5,95 | **1,58 s · LCP 2,71** |
| Entreprises | 1,72 s · 2,03 s (LCP 1,81) | 4,54 s · LCP 4,25 | 1,66 s · LCP 1,54 |
| Courrier | 1,55 s · 2,04 s (LCP 1,75) | 2,98 s · LCP 2,83 | 1,61 s · LCP 1,61 |
| Réglages | 1,71 s · 2,57 s (LCP 2,62) | 4,59 s · LCP 4,79 | 2,10 s · LCP 2,38 |
| Fiche `/offres/<id>` | 7,97 s (LCP 8,20) | **3,93 s** · LCP 4,01 | 1,78 s · LCP 3,28 |

Lecture honnête : les mesures « avant » du § 2 n'étaient pas toutes prises à froid (seule la première série
l'était, en partie) ; la comparaison contrôlée est le banc du § 8.2. **À chaud, la prod est 1,2 à 3 fois plus
rapide** (Aujourd'hui 2,59 → 1,38 s, Pipeline 4,71 → 1,58 s, fiche 7,97 → 1,78 s). **À froid, elle reste lente
(3 à 6,7 s)** : ce n'est plus le code, c'est l'instance (§ 8.3). HTML inchangé (1,7-2,1 Mo : les dossiers,
§ 7).

### 8.2 Banc contrôlé (`scripts/perf/measure-shell.mts`, même méthode et même session qu'au § 2)

| Lecture | Avant | Après |
|---|---|---|
| layout du shell, après 90 s de pause | 8 275 ms | **3 355 ms** (médiane de 3 : 3 502 · 3 355 · 2 773) |
| layout, juste après | 2 606 ms | **1 085 ms** (936-1 416) |
| layout, à chaud (médiane de 5) | 1 688 ms, 32 requêtes, 2 vagues | **544 ms, 4 requêtes, 1 vague** |
| shell seul | 1 727-2 528 ms, 19-21 requêtes | **676 ms, 1 requête** |
| Réseau seul | 1 319-1 621 ms, 10 requêtes, 2 vagues | **122 ms, 2 requêtes, 1 vague** |
| Inbox (vue servie) | 886-930 ms | **368 ms** |
| Aujourd'hui (tranche) | 905-1 373 ms, 4 requêtes, 2 vagues | **311 ms, 2 requêtes, 1 vague** |

En base (journaux Supabase des chargements ci-dessus) : `shell_bundle` **2,0 à 5,7 s à froid** (médiane ~3 s),
**0,5 à 1,6 s à chaud**, pour 0,12 s mesurés en base seule à chaud (§ 2) ; `reseau_bundle` 0,75-2,0 s à froid,
0,12-0,47 s à chaud. L'écart froid / chaud, c'est le swap (§ 8.3).

### 8.3 L'instance : Nano, en manque de mémoire — passer à Small ?

**Ce que tourne Kairo** : l'organisation Supabase est en **plan Free** (`get_organization` : `plan: free`), et
la doc Supabase dit « Nano (free plan) » (Compute and Disk). Métriques de l'instance (point de métriques du
projet, 26/10 19:00 UTC) : **454 Mo de RAM au total, 80 à 157 Mo disponibles, 545 à 615 Mo en swap** — plus
que la RAM. Compteurs depuis le démarrage (~12 jours) : 51,6 M pages relues du swap (~210 Go, ~17 Go par jour).

**Le swap pendant les mesures** :

| Fenêtre | Relu du swap | Écrit au swap | CPU utile | Attente disque |
|---|---|---|---|---|
| Aujourd'hui + Inbox, froid et chaud (220 s) | 62 372 pages, ~244 Mo | 77 979 pages, ~305 Mo | 10,8 s | 30,0 s |
| 3 cycles du banc à froid (287 s) | 119 291 pages, ~466 Mo | 103 704 pages, ~405 Mo | 6,5 s | 27,1 s |

L'instance attend le disque 3 à 4 fois plus longtemps qu'elle ne calcule : après une pause, la mémoire de
Postgres et de PostgREST est repartie en swap, et chaque reprise la relit — sur un disque Nano limité à
**250 IOPS et 5 Mo/s de base** (rafales possibles tant que le budget d'E/S tient ; épuisé, 466 Mo se relisent
en plus d'une minute). C'est le « froid » : `shell_bundle` 0,12 s en base, 2 à 5,7 s à la reprise. Le CPU,
lui, est peu chargé (6,5 à 10,8 s de calcul sur 220-287 s, deux cœurs).

**Prix réels** (doc Supabase, Compute and Disk + page Pricing, lues le 26/10) :

| Instance | Prix de l'instance | RAM | CPU | Disque de base | Coût total pour Kairo |
|---|---|---|---|---|---|
| Nano (aujourd'hui) | 0 $ (plan Free) | 0,5 Go | partagé | 250 IOPS, 5 Mo/s | **0 $/mois** |
| Micro | ~10 $/mois | 1 Go | 2 cœurs ARM partagés | 500 IOPS, 11 Mo/s | Pro 25 $ − 10 $ de crédits + 10 $ = **25 $/mois** |
| Small | ~15 $/mois | 2 Go | 2 cœurs ARM partagés | 1 000 IOPS, 22 Mo/s | Pro 25 $ − 10 $ + 15 $ = **30 $/mois** |
| Large | ~110 $/mois | 8 Go | 2 cœurs ARM dédiés | 3 600 IOPS, 79 Mo/s | 125 $/mois |

(Micro et Small exigent le plan Pro à 25 $/mois, qui inclut 10 $ de crédits de calcul — « cover one project
on Micro compute ». Changer d'instance coupe la base moins de 2 minutes.)

**Verdict : oui, Small, pour 30 $/mois.** Ce qui manque est la mémoire, pas le CPU : Kairo occupe ~0,9 Go
(374 Mo en RAM + 545 Mo en swap au moment de la mesure). Micro (1 Go) tiendrait tout juste, sans marge pour
le cache des pages de la base (156 Mo) — il continuerait de paginer sous charge ; Small (2 Go) loge tout avec
~1 Go de marge et quadruple le débit disque de base. Le CPU reste partagé dans les deux cas, mais il n'est pas
le goulot (ci-dessus). Attendu, à vérifier après le changement : à froid ≈ à chaud, soit le layout autour de
0,5-1 s au lieu de 3,4 s, et plus de requête coupée au délai de 8 s. Pour une app payante, le plan Pro retire
aussi la mise en pause d'un projet Free après une semaine sans activité et allonge la rétention des journaux.
Large (CPU dédié, 125 $/mois) ne se justifie pas aujourd'hui. Décision et paiement : Ben (rien n'a été changé).

### 8.4 Un défaut de #100 trouvé en re-mesurant, corrigé ici

Le middleware ne devait plus poser la question au paywall pour les préchargements de Next ; il la posait
toujours : **Next retire les en-têtes RSC (dont `next-router-prefetch`) avant le middleware**
(`next/dist/server/web/adapter.js` : « Headers should only be stripped for middleware »), et le test de #100
construisait la requête à la main. En prod : après chaque page, une rafale de 5 à 12 `kairo_has_access` (un par
lien de la sidebar préchargé, vu dans les journaux Vercel et Supabase), jusqu'à 650 ms chacun en pleine
reprise. Correctif : un « oui » de la base vaut **une minute par compte** dans le middleware ; un « non » et une
erreur ne sont jamais gardés (l'abonné qui vient de payer entre aussitôt ; une base en panne laisse passer sans
que ce passage compte) ; la fin d'un accès se voit au plus une minute plus tard à l'écran, la RLS fermant les
données tout de suite. Test : `paywall-middleware.test.mts` (5 cas).
