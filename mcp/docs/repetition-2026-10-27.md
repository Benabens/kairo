# Répétition locale du MCP HTTP public — 27/10/2026 (phase 5a)

> Session headless, branche `mcp-repetition` (partie de main `4b1f411f`). **Rien n'a été appliqué en
> production**, aucun réglage Supabase / Railway / DNS touché, aucune clé service_role, aucun `.env`.
> Checklist suivie : `mcp/docs/mise-en-service.md`.

## Verdict

**NO-GO pour la 187 telle qu'elle est sur main. GO sous condition avec la 187 de cette branche.**

La 187 de main, appliquée en prod, aurait refusé (42501) **toutes les requêtes PostgREST `anon` et
`service_role`** : scraper, workers Railway, crons, et tout ce que l'app lit sans session. Corrigée
ici, prouvée par une contre-épreuve. Condition restante avant l'étape 2 : rejouer le banc une fois
devant un **vrai PostgREST** (§ 6) — impossible dans cette session (§ 1).

| Étape de la checklist | Verdict | Pourquoi |
|---|---|---|
| § 0 PR `mcp-v2-public` fusionnée | GO | dans main (`mcp/docs/mise-en-service.md`, `187_mcp_token_role.sql` présents) |
| § 0 `prelaunch` | voir § 5 | rapport `docs/audits/prelaunch/PRELAUNCH-AUDIT-2026-10-27-mcp-http.md` |
| § 0 feu vert de Ben | GO | donné (brief du 27/10) |
| § 1 répétition locale | **GO après correctif** (PG 18.6 / PGlite) ; vrai PostgREST : **à faire** (§ 6) | § 2 et § 3 |
| § 2 migration 181 | GO | test SQL vert, en prod : non (§ 4) |
| § 2 migration 186 | GO | test SQL + paywall verts, en prod : non |
| § 2 migration 187 | **NO-GO (main) / GO (cette branche) après § 6** | § 3 |
| § 3-9 (preuve, hook, OAuth, Railway, DNS, sonde) | non exécutables ici | relus ; sonde complétée (refresh, § 7) |

## 1. Environnement : ce que la session pouvait lancer

Le mode d'autorisation de la session refuse `initdb`, `pg_ctl`, `postgrest` (même `--version`) et
`scraper/tests/pg/embedded.sh`. PostgREST 16.5 est installé (`brew install postgrest`) mais n'a pas pu
être lancé ; pas de Docker sur la machine. Le Postgres du port 54329 appartient peut-être à une autre
session : pas touché.

Donc, comme en phases 3 et 4 : **PGlite 0.5.12 = PostgreSQL 18.6 compilé en WASM**, exposé en
protocole Postgres sur `127.0.0.1:54349` (`@electric-sql/pglite-socket`), avec les stubs `auth` /
`storage` du scraper, les rôles `authenticator` (NOINHERIT, membre d'anon / authenticated /
service_role) et `supabase_auth_admin` créés **avant** les migrations (comme chez Supabase), puis
**les 101 migrations de main, 001 → 191**, toutes appliquées sans erreur. Les clients sont les vrais :
`psql` 17, `psycopg` (pytest), `pg` (Node).

Limite de PGlite à connaître : **un seul backend** pour toutes les connexions. Un test qui change
`session authorization` contamine la connexion suivante (vu trois fois, toujours après le test 187).
D'où une base neuve par série et l'ordre des tests ci-dessous. Sur un vrai Postgres, sans objet.

## 2. § 1 de la checklist, résultats bruts (passe finale, base neuve, 187 corrigée)

```
migrations appliquées : 101 (dernière : 191_signup_attribution.sql)
psql -f mcp/sql/181_mcp_rate_limit.test.sql   → OK 181_mcp_rate_limit
psql -f mcp/sql/186_mcp_task.test.sql         → OK 186_mcp_task
psql -f mcp/sql/187_mcp_token_role.test.sql   → OK 187_mcp_token_role   (renforcé, § 3)
uv run pytest tests/test_paywall_db.py tests/test_safeupdate_db.py -q
                                              → 24 passed, 1 skipped
   (ignoré : test_safeupdate_db.py:113, la vraie bibliothèque pg-safeupdate — absente de PGlite ;
    le balayage statique des fonctions, lui, passe)
mcp : tsx --test (KAIRO_TEST_DB_URL posé, suite SQL 181 active) → 383 tests, 383 pass
mcp : token-role-sql.test.mts (187)                              → 1 pass
mcp : npm run typecheck                                          → vert
retour arrière 187 (supabase/rollback/187_*_down.sql) → rôle, fonctions, schéma, pre-request : 0 ;
   ré-application de la 187 ensuite → rôle 1, fonctions 2, pre-request branché (idempotente)
```

`npm test` est lancé fichier par fichier en série (`--test-concurrency=1`) et le fichier 187 à part,
à cause du backend unique de PGlite. Sur `embedded.sh`, `npm test` tel quel convient.

Correctif de test au passage : `src/transport/http.test.mts` « corps > 1 Mo » échouait **à chaque
passe complète** (`fetch failed: write EPIPE`) et passait seul. Le serveur refuse sur le
`Content-Length` annoncé sans lire le corps (correct) ; `fetch` écrivait encore le Mo quand la
connexion se fermait. Le test n'envoie plus que les en-têtes : 413 déterministe. Code serveur inchangé.

## 3. Le bloquant trouvé : la 187 de main cassait anon et service_role

### Constat

`public.kairo_pre_request()` (main) :

```sql
if who = 'authenticated'
   and nullif(… 'client_id' …) is not null
   and not kairo_private.mcp_proof_ok() then
```

PL/pgSQL prépare cette condition **d'un bloc** : le nom qualifié `kairo_private.mcp_proof_ok` exige
`USAGE` sur `kairo_private`, et l'initialisation de l'expression vérifie `EXECUTE` sur la fonction,
**sans court-circuit du `and`**. Seuls `authenticated` et `kairo_mcp` ont ces droits. Pour `anon` et
`service_role`, le pre-request lève donc 42501 — et PostgREST refuse la requête.

Reproduction (connexion neuve, séquence PostgREST, 187 de main) :

```
service_role : ERROR: permission denied for schema kairo_private
               LIGNE 3 : and not kairo_private.mcp_proof_ok()
               CONTEXTE : PL/pgSQL function kairo_pre_request() line 17 at IF
anon         : même erreur
anon, après une requête authenticated sur la même connexion :
               ERROR: permission denied for function mcp_proof_ok
```

Banc (§ 3 ci-dessous), 187 de main, pre-request branché vs débranché : 10 écarts, tous dans ce
sens — `service · application / my_opportunity / subscription / reseau.person / kairo_has_access /
inbox_counts / reseau_bundle` : `ok` sans, `ERR 42501` avec ; `anon · application / subscription` :
idem.

**Effet en prod si la 187 de main avait été appliquée** : scraper (`db.upsert_opportunities`…),
`kairo-llm-worker`, `kairo-apply`, `kairo-copilot`, crons Railway (scan, saison, sauvegarde) et toute
lecture anonyme de l'app refusés dès la première requête de chaque connexion. Le retour arrière § 10.2
de la checklist l'aurait réparé, mais le contrôle prévu après l'application (« Ben ouvre l'app ») ne
l'aurait PAS vu : une session connectée est `authenticated`.

**Pourquoi le test SQL de la phase 4 ne l'a pas vu** : il se joue dans **une seule transaction**.
L'expression, initialisée une fois sous `kairo_mcp` ou `authenticated`, est réutilisée pour anon
sans revérifier les droits. PostgREST ouvre une transaction par requête.

### Correctif (`supabase/migrations/187_mcp_token_role.sql`, non appliquée, donc éditable)

1. **IF imbriqués** : seul un jeton `authenticated` **qui porte un `client_id`** atteint la ligne qui
   nomme `kairo_private`. Anon, service_role et l'app ne font que deux comparaisons de texte.
2. `grant execute on function public.kairo_pre_request() to service_role` (dit, plus hérité des droits
   par défaut de Supabase).
3. `kairo_mcp` reprend le `statement_timeout` d'`authenticated` s'il en a un (Supabase : 8 s).
   PostgREST v12+ applique les réglages du rôle **du jeton** (`kairo_mcp`), pas ceux du rôle posé
   ensuite par le pre-request : sans ceci, une requête MCP tournait sans la limite d'`authenticated`.

Test renforcé (`mcp/sql/187_mcp_token_role.test.sql`) : bloc **3 bis** — anon puis service_role
appellent le pre-request **en premier** dans la transaction (comme une connexion neuve) ; contrôle du
`statement_timeout` recopié et du droit de service_role. **Contre-épreuve** : le même test avec la 187
de main échoue exactement au bloc 3 bis (`permission denied for schema kairo_private`, ligne 142).

## 4. (a)-(e) : banc du pre-request (`mcp/scripts/pre-request-bench.mjs --sql`)

Chaque requête rejoue la séquence de PostgREST, une transaction par requête (lecture seule pour un
GET) : session `authenticator`, `set_config` de `search_path`, `role`, `request.jwt.claims`,
`request.method`, `request.path`, `request.headers`, `request.cookies`, puis
`select public.kairo_pre_request()` si le pre-request est branché, puis la requête. Neuf identités ×
treize opérations de l'app (À faire en lecture / écriture / modification / suppression, candidatures,
`my_opportunity`, abonnement, `reseau.person`, RPC `kairo_has_access`, `shell_bundle`,
`inbox_counts`, `reseau_bundle`, écriture pour l'autre compte), paywall **activé**, A abonnée, B non.

**Résultat, 187 corrigée : BANC 187 VERT, 119/119 contrôles.**

| | Résultat |
|---|---|
| (a) app A et app B (`authenticated` sans `client_id`), service_role | 39 opérations : résultat identique (lignes, empreinte des lignes, code d'erreur) pre-request branché et débranché ; toutes les opérations de l'app passent pour A ; B fermée par le paywall comme avant |
| (b) `kairo_mcp` sans preuve, `kairo_mcp` avec mauvaise preuve, `authenticated` à `client_id` sans preuve | 39 / 39 refus `42501` |
| (c) `kairo_mcp` + preuve | identique à l'app du même compte sur les 12 opérations (A et B, paywall compris) ; écrire pour l'autre compte : refusé (RLS) ; sans pre-request, même avec la preuve, rien ne passe (fermé, pas ouvert) |
| (d) anon | 13 opérations identiques branché / débranché ; aucune ligne de compte lue |

(e) latence, 300 requêtes alternées par cas, PGlite sur la même machine (ms) :

| Requête | App sans pre-request | App avec | Δ médiane | MCP avec preuve |
|---|---|---|---|---|
| lecture `todo` | 0,406 (p95 0,484) | 0,477 (p95 0,554) | **+0,071** | 0,500 (p95 0,579) |
| RPC `shell_bundle` | 2,243 (p95 2,607) | 2,360 (p95 2,702) | **+0,117** | 2,386 (p95 2,855) |

Fonction seule, côté serveur : **2,8 µs** par appel pour un jeton de l'app, **8,6 µs** pour une
vérification de preuve (SHA-256 + index). Le Δ mesuré est surtout l'aller-retour d'une instruction de
plus entre le client et Postgres ; chez Supabase, PostgREST et Postgres sont sur le même hôte. À
comparer aux 3-6,7 s à froid de `docs/perf-2610/RAPPORT.md` : négligeable.

## 5. `prelaunch`

Rapport : `docs/audits/prelaunch/PRELAUNCH-AUDIT-2026-10-27-mcp-http.md`. Verdict : **pas prêt
aujourd'hui, prêt sous conditions** ; la conception (S3 fermé par défaut, jeton vérifié, paywall,
quota, Host, CORS) est jugée saine, le risque est dans la mise en service.

| # | Constat | Suite |
|---|---|---|
| 🔴 R1 | 187 de main : anon / service_role refusés | corrigé ici (§ 3) ; rouge tant que #103 n'est pas fusionnée et que § 6 n'est pas vert |
| 🟠 O1 | la checklist ne vérifiait après la 187 que l'app connectée | corrigé (`mise-en-service.md` § 1 et § 2) |
| 🟠 O2 | hook sans `USAGE` sur `public` pour `supabase_auth_admin` (doc Supabase) : un hook en échec bloque toutes les connexions | corrigé dans la 187 |
| 🟠 O3 | DCR ouvert : un client peut se nommer « Claude » ; « toujours après ta confirmation » est faux face à un client hostile (il répond lui-même à l'élicitation) | phrase corrigée + test ; **à décider par Ben** : badge « application reconnue » (liste blanche d'hôtes de retour) ou DCR coupé |
| 🟠 O4 | `PUT /auth/v1/user` avec un jeton OAuth non testé (prise de compte possible) | sonde étape 5 bis (un 2xx = ÉCHEC) ; **Ben** : « Secure email change » et réauthentification pour le mot de passe, dans Supabase › Authentication |
| 🟠 O5 | politique de confidentialité muette sur le MCP et les applications connectées | **à rédiger / valider par Ben** (`app/src/lib/legal.ts`) |
| 🟡 | corps lu avant l'authentification (1 Mo anonyme), `npm audit` (transitives non importées, S19), pas de Sentry ni de sonde externe sur `/healthz`, image non épinglée, instance unique | au fil de l'eau |

## 6. Ce qui reste à faire AVANT l'étape 2 : le banc devant un vrai PostgREST (Cowork, 10 min)

La séquence rejouée est celle de la doc PostgREST ; le banc sait aussi parler au vrai serveur. Point
important : `scraper/tests/pg/rest.sh` connecte PostgREST en **superutilisateur** — le réglage
`pgrst.db_pre_request` posé sur `authenticator` n'y serait pas lu. Il faut le connecter **en
`authenticator`** :

```bash
cd scraper && ./tests/pg/embedded.sh reset            # 001 → dernière (187 corrigée comprise)
URL=postgresql://postgres@127.0.0.1:54329/postgres
psql "$URL" -c "do \$\$ begin if not exists (select 1 from pg_roles where rolname='authenticator') then create role authenticator noinherit; end if; end \$\$" \
            -c "alter role authenticator login" -c "grant anon, authenticated, service_role to authenticator" \
            -c "create role supabase_auth_admin nologin" 2>/dev/null
psql "$URL" -f ../supabase/migrations/187_mcp_token_role.sql   # se branche maintenant sur authenticator
SECRET=repetition-locale-uniquement-0123456789abcdef
PGRST_DB_URI=postgresql://authenticator@127.0.0.1:54329/postgres PGRST_DB_SCHEMAS=public,reseau \
  PGRST_DB_ANON_ROLE=anon PGRST_JWT_SECRET=$SECRET PGRST_SERVER_PORT=54382 postgrest &
cd ../mcp && npm i --no-save pg && node scripts/pre-request-bench.mjs \
  --rest http://127.0.0.1:54382 --admin "$URL" --jwt-secret $SECRET
# attendu : « BANC 187 VERT » ; puis kill %1
```

Le mode `--rest` débranche / rebranche le pre-request par `alter role authenticator … ` +
`notify pgrst, 'reload config'`. **Il n'a pas été exécuté** dans cette session (PostgREST refusé).

## 7. Autres correctifs

- **Sonde de prod** (`mcp/scripts/oauth-probe.mjs`) : ajout de l'étape **2 bis**, le jeton
  **renouvelé** (`grant_type=refresh_token`) doit être lui aussi `role kairo_mcp` avec `client_id`, et
  refusé par PostgREST en direct. Raison : si le hook de Supabase ne voyait pas le `client_id` au
  renouvellement, le jeton renouvelé serait un `authenticated` sans `client_id` — complet, et
  invisible pour le pre-request. La doc (`s3.md` § 2) dit que le hook est appelé à chaque émission ;
  c'est la seule façon de le vérifier. Échec = on n'ouvre pas.

## 8. État de la prod (lecture seule, 27/10)

`supabase migration list --linked --workdir ~/Projects/kairo` (lien du checkout principal, lecture
seule) : remote = local de 001 à 191, **sauf 181, 186, 187 absentes** — conforme à la checklist
(rien du MCP HTTP en prod). Aucun réglage Auth / hook / OAuth Server lu : pas d'accès en lecture
seule depuis le CLI.

## 9. Conflit de numéro avec la PR #98

Constat : **les fichiers ne sont plus en conflit**. La PR #98 (`recherche`) ajoute
`supabase/migrations/192_research_programs.sql` (renumérotée le 26/10, le fichier le dit) et la #99
`193_lab_contact.sql`. Seuls leurs **titres** disent encore « migration 187 » / « 188 » : à corriger
par leur session pour éviter qu'on applique la mauvaise. Numéros pris : 179 (#92), 181, 185-187, 190,
191, 192 (#98), 193 (#99). **Prochain numéro libre conseillé : 194.**

## 10. Fichiers de la PR

- `supabase/migrations/187_mcp_token_role.sql` — correctif (non appliquée en prod, donc éditable).
- `mcp/sql/187_mcp_token_role.test.sql` — bloc 3 bis, `statement_timeout`, droit de service_role.
- `mcp/scripts/pre-request-bench.mjs` — banc (a)-(e), modes `--sql` et `--rest`.
- `mcp/scripts/oauth-probe.mjs` — étape 2 bis (jeton renouvelé), 5 bis (`PUT /auth/v1/user` refusé).
- `app/src/lib/oauth-consent.ts` (+ test) — la page de consentement ne promet plus une confirmation
  qu'un client hostile peut contourner (O3).
- `mcp/src/transport/http.test.mts` — test 413 déterministe.
- `mcp/docs/mise-en-service.md`, `mcp/docs/s3.md`, `mcp/SECURITY-REVIEW.md` — renvois.
- `docs/audits/prelaunch/PRELAUNCH-AUDIT-2026-10-27-mcp-http.md`.
