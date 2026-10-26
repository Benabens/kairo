# Kairo MCP v2 — module A : transport HTTP, OAuth, déploiement Railway

> Rapport du module A (ARCHITECTURE.md § 13 A). Session headless du 26/10/2026, branche `mcp-v2-A`.
> **Rien n'est déployé, rien n'est créé** (ni service Railway, ni DNS, ni réglage Supabase), la migration
> 181 n'est **pas appliquée**. Le stdio de Ben (`dist/server.js`) est inchangé.

Sources lues (26/10) : spec MCP 2026-07-28 `basic/transports/streamable-http.mdx` et
`basic/authorization/index.mdx` (dépôt `modelcontextprotocol/modelcontextprotocol`) ; doc Supabase
« OAuth 2.1 Server » (getting-started, token-security, mcp-authentication) ; JWKS public du projet
Kairo (`ES256`, vérifié en direct) ; SDK `@modelcontextprotocol/sdk` 1.32.1 (`server/streamableHttp.d.ts`) ;
schéma `railway.schema.json`.

## 1. Ce qui est fait

| Fichier | Rôle |
|---|---|
| `src/http-server.ts` | entrée HTTP : config → registre → quota → moteur → vérificateur → `serveHttp` ; SIGTERM propre |
| `src/transport/http.ts` | `serveHttp(opts)` (remplace le stub) ; options étendues de façon additive |
| `src/transport/http/handler.ts` | routeur : healthz, Host, Origin, RFC 9728, `POST/GET/DELETE /mcp`, CORS |
| `src/transport/http/modern.ts` | 2026-07-28 sans état : une `Envelope` par POST, JSON ou SSE de progression, annulation à la fermeture |
| `src/transport/http/legacy.ts` | 2025-11-25 : `StreamableHTTPServerTransport` + `createSdkServer()` avec sessions en mémoire |
| `src/transport/http/headers.ts` | `MCP-Protocol-Version` / `Mcp-Method` / `Mcp-Name` vs corps (base64 `=?base64?…?=`) → -32020 |
| `src/transport/http/gate.ts` | paywall devant le moteur (les deux ères) + compte courant (AsyncLocalStorage) pour le quota |
| `src/transport/http/quota.ts` | `Quota` partagé : seau local puis `rate_limit_hit('mcp_call' / 'mcp_write')` |
| `src/transport/http/config.ts` | variables, refus de démarrer (clé d'état, clé service_role, URL non https) |
| `src/transport/http/respond.ts` | réponses JSON / JSON-RPC, statuts HTTP, lecture bornée du corps |
| `src/auth/http/verify.ts` | JWT : JWKS (jose), algorithmes asymétriques, `iss`, `exp`/`nbf` ±30 s, `role`, liaison à la ressource |
| `src/auth/http/resolver.ts` | jeton → `AuthContext` (client supabase-js clé anon + jeton) + `hasAccess()` (paywall, cache) |
| `src/auth/http/metadata.ts` | document RFC 9728 et défi `WWW-Authenticate` |
| `deploy/Dockerfile`, `deploy/railway.json`, `.dockerignore` | image `node:22-alpine`, `node dist/http-server.js`, une instance |
| `supabase/migrations/181_mcp_rate_limit.sql` + `sql/181_mcp_rate_limit.test.sql` | règles `mcp_call` (600/h), `mcp_write` (60/h) — **écrite, testée, non appliquée** |
| tests | `auth/http/verify.test.mts`, `transport/http/units.test.mts`, `transport/http.test.mts`, `http-server.test.mts`, `transport/http/rate-limit-sql.test.mts` ; outils `transport/http/testkit.mts` |

## 2. Comportement du point `/mcp`

| Requête | Réponse |
|---|---|
| `GET /healthz` | 200 (avant le contrôle de Host : sonde Railway) |
| `Host` hors liste | 403 (DNS rebinding) |
| `Origin` présente et hors liste | 403, erreur JSON-RPC sans id (spec) ; absente = client hors navigateur, admis |
| `GET /.well-known/oauth-protected-resource/mcp` (et sans `/mcp`) | 200, RFC 9728, `Access-Control-Allow-Origin: *`, cache 1 h |
| `POST` non JSON / > 1 Mo / JSON illisible | 415 / 413 / 400 -32700 |
| `POST` moderne, en-têtes ≠ corps (ou absents) | 400 -32020 `HeaderMismatch` (avant l'authentification) |
| `POST` moderne, `_meta` sans `clientCapabilities` (ou en-tête 2026 sans `_meta`) | 400 -32602 (avant l'authentification) |
| moderne, capacité client requise non déclarée (élicitation, Tasks) | 400 -32021 `requiredCapabilities` |
| `POST` moderne `server/discover` sans jeton | 200, anonyme (sonde de version) |
| `POST` sans jeton / jeton refusé | 401 + `WWW-Authenticate: Bearer resource_metadata="https://mcp.kairocareer.app/.well-known/oauth-protected-resource/mcp"` (+ `error="invalid_token"` si un jeton était présenté) |
| JWKS injoignable | 503 -32014 + `Retry-After` (panne, pas un refus) |
| moderne, version inconnue / méthode inconnue | 400 -32022 `{supported, requested}` / 404 -32601 |
| moderne, notification | 202 sans corps ; réponse JSON-RPC envoyée par le client → 400 -32600 |
| moderne, `progressToken` + `Accept: text/event-stream` | SSE ouvert à la 1re notification (`X-Accel-Buffering: no`), réponse finale, fin |
| legacy `initialize` | session SDK (`Mcp-Session-Id`, UUID v4) ; requêtes suivantes avec la session |
| legacy, session inconnue ou d'un autre compte | 404 (le client rouvre une session) |
| `GET`/`DELETE` sans session | 405 `Allow: POST` (2026-07-28 : plus de flux GET ni de DELETE) |
| compte sans abonnement | `tools/call` → `isError` `abonnement_requis` ; autre méthode → -32011 ; `server/discover` servi |

Un POST moderne = `_meta["io.modelcontextprotocol/protocolVersion"]` dans le corps. Un en-tête
`MCP-Protocol-Version: 2026-07-28` sur un corps sans `_meta` protocolVersion, ou un `_meta` sans
`clientCapabilities` → 400 -32602 (champ requis absent ; -32020 avant la phase 3, voir
`docs/conformance.md`). `tasks/get|update|cancel` : `Mcp-Name` = `params.taskId` (ext-tasks). `Mcp-Session-Id`
sur une requête moderne : ignoré. `subscriptions/listen` : non servi (-32601, listes statiques).

## 3. Authentification (§ 7.2) — ce que fait Supabase, ce que nous vérifions

**Supabase Auth, serveur OAuth 2.1** (doc du 26/10) : jetons d'accès = JWT du projet avec
`aud: "authenticated"`, `role: "authenticated"`, `client_id`, `iss = https://<ref>.supabase.co/auth/v1` ;
découverte `https://<ref>.supabase.co/.well-known/oauth-authorization-server/auth/v1` (RFC 8414,
chemin inséré : cohérent avec l'émetteur publié dans nos métadonnées) ; JWKS
`…/auth/v1/.well-known/jwks.json` (Kairo : `ES256`, vérifié) ; enregistrement des clients :
**DCR** (`allow_dynamic_registration`) ou client pré-enregistré. **Non documentés** au 26/10 :
CIMD (Client ID Metadata Documents, préféré par la spec 2026-07-28), report de `resource`
(RFC 8707) dans `aud`, `iss` dans la réponse d'autorisation (RFC 9207). Le serveur OAuth n'est
**pas activé** sur le projet Kairo (découverte en 404 le 26/10).

Vérification (`verify.ts`) : signature JWKS (`ES256`/`RS256`/`EdDSA` ; `HS256` refusé), `iss`
exact, `exp`/`nbf` à 30 s près, `sub` UUID, `role = authenticated`, compte non anonyme, puis
**liaison** : `aud` contient `KAIRO_MCP_PUBLIC_URL` (forme canonique) → accepté ; `aud` nomme
une AUTRE URL → refusé ; sinon `client_id` exigé (jeton du serveur OAuth, jamais un jeton de
session de l'app : pas de token passthrough). `KAIRO_MCP_AUDIENCE=strict` exige l'URL dans `aud`
— à activer le jour où Supabase reporte `resource`. Le jeton n'est jamais journalisé (seule la
raison du refus), ni gardé (empreinte SHA-256 pour le cache du paywall), ni passé au SDK
(`AuthInfo.token` vide, le compte résolu voyage dans `extra`).

Client du compte : `createClient(url, anonKey, { accessToken })` → RLS de `sub` + politique
`paywall`. Paywall : `rpc("kairo_has_access")` une fois par jeton, gardé jusqu'à `exp` (5 min au
plus) ; base muette → `indisponible`, jamais un accès ouvert par défaut.

## 4. Quota

Seau en mémoire d'abord (120 en rafale, 2/s, pondéré par `cost`), puis `rate_limit_hit` avec le
jeton du compte : `mcp_call` à chaque appel payant, `mcp_write` en plus pour un outil
`readOnlyHint: false`. Plafond → `quota_depasse` + `retryAfterMs`. Migration 181 absente → la base
répond 22023, l'action est ignorée ensuite (`rate_limit.scope_absent`, une fois) : **le service
peut partir avant la migration**. Base muette → l'appel passe (`rate_limit.unavailable`), comme l'app.

Test de la 181 : `sql/181_mcp_rate_limit.test.sql` (règles, 61e écriture refusée avec délai,
compteurs séparés par compte, aucune lecture ni réglage direct, anon refusé, idempotente),
lancé par `rate-limit-sql.test.mts` quand `KAIRO_TEST_DB_URL` est défini. **Exécuté ici sur
PGlite 0.5.11** (stub auth du scraper + 071 + 181 ; contre-épreuve qui échoue bien) : `initdb` /
`psql` étaient refusés à cette session headless. À rejouer sur `scraper/tests/pg/embedded.sh`
(phase 3 ou Cowork) : `KAIRO_TEST_DB_URL=… npm test --prefix mcp`.

## 5. Sessions legacy : une seule instance

L'élicitation 2025-11-25 est une requête serveur → client sur le flux SSE du POST en cours ; la
réponse arrive par un autre POST qui doit retrouver la même session → état en mémoire →
`numReplicas: 1` (`deploy/railway.json`). Sessions liées au compte qui les ouvre (autre `sub` →
404), 30 min d'inactivité, 20 par compte, 1 000 au total. Chaque requête de la session agit avec
SON jeton. Le chemin moderne est sans état et passerait à plusieurs instances (même
`KAIRO_MCP_STATE_KEY` : `requestState` ouvert par une autre instance, testé).

## 6. Mesures (26/10)

- `npm run verify` : vert, **153 tests** (dont 60 du module A), 1 suite SQL ignorée sans base.
- Rejeu des étapes du Dockerfile hors Docker (pas de démon sur la machine) : `npm ci` →
  build → `npm prune --omit=dev` → `node dist/http-server.js` : prêt avec 5 outils, `/healthz`
  200, métadonnées 200, `initialize` sans jeton 401 + défi conforme, SIGTERM → code 0 en 3 ms.
  `node_modules` de prod 35 Mo, `dist/` 272 Ko. **L'image Docker elle-même n'a pas été construite.**

## 7. Demandes au socle (phase 3)

1. `Quota.take(userId, action, cost)` ne reçoit pas le client du compte : contourné par
   `currentAuth` (AsyncLocalStorage, `gate.ts`). Proposition : `take(ctx | {userId, db}, …)`.
2. Le paywall vit dans le transport (`gateEngine`) faute de crochet « avant dispatch » dans le
   moteur ; il fabrique lui-même le résultat `isError` (forme copiée de `toolError` du moteur).
   Proposition : `EngineOptions.authorize?(env) → KairoError | null`.
3. `McpError` du SDK préfixe `message` par « MCP error <code>: » ; le chemin moderne le retire
   (`modern.ts`). Le moteur pourrait exposer le message d'origine.
4. `AuthContext` pourrait porter `expiresAt` (le SDK l'exige dans `AuthInfo`) au lieu du sous-type
   `HttpAuthContext`.

## 8. Mise en service — pour Cowork / Ben (rien n'est fait)

> **Phase 4 (26/10) : la checklist à jour et ordonnée est `docs/mise-en-service.md`** (migrations 181,
> 186, 187, hook, preuve `KAIRO_MCP_DB_PROOF`, consentement, DNS, sonde de bout en bout, retour
> arrière). Ce qui suit est la version du module A, gardée pour l'historique ; depuis S3
> (`docs/s3.md`), le service refuse de démarrer sans `KAIRO_MCP_DB_PROOF` et n'accepte que les
> jetons `role = kairo_mcp`.

Ordre conseillé ; chaque étape est réversible.

1. **Supabase › Authentication › OAuth Server** : activer ; *Authorization Path* = page de
   consentement de l'app (ex. `/oauth/consent` sur `https://app.kairocareer.app`, Site URL actuel) ;
   Dynamic Client Registration **activé** (Claude Code / Desktop / claude.ai s'enregistrent seuls ;
   CIMD non proposé par Supabase au 26/10). Clés de signature déjà asymétriques (ES256) ✔.
2. **Page de consentement** : PR **app** séparée (hors `mcp/`), avec
   `supabase.auth.oauth.getAuthorizationDetails / approveAuthorization / denyAuthorization`.
   Sans elle, le flux OAuth s'arrête à l'autorisation.
3. **Migration 181** (facultative au démarrage, voir § 4) : rejouer le test sur `embedded.sh`, puis
   appliquer (Cowork), `supabase migration list --linked` pour vérifier.
4. **Railway** — lister d'abord : `railway status`, `railway service list` dans le projet **existant**
   `kairo` (`048a0378-e586-4674-bb07-f25b156f9c88`) ; ne rien créer s'il existe déjà un `kairo-mcp`.
   Créer le service `kairo-mcp` depuis le dépôt `Benabens/kairo`, branche `main` : *Root Directory*
   `/mcp`, *Config file* `/mcp/deploy/railway.json` (Dockerfile `deploy/Dockerfile` ; à défaut,
   variable `RAILWAY_DOCKERFILE_PATH=deploy/Dockerfile`), une instance, région EU West.
   Variables (jamais de service_role, le serveur refuse de démarrer avec) :

   | Variable | Valeur |
   |---|---|
   | `KAIRO_SUPABASE_URL` | `https://ealoldcwufvzytyhonpi.supabase.co` |
   | `KAIRO_SUPABASE_ANON_KEY` | clé anon / publishable (celle de l'app) |
   | `KAIRO_MCP_STATE_KEY` | `openssl rand -base64 32` (secret, à garder stable) |
   | `KAIRO_MCP_PUBLIC_URL` | `https://mcp.kairocareer.app/mcp` |
   | `KAIRO_MCP_ALLOWED_ORIGINS` | vide au départ (clients hors navigateur) ; `https://claude.ai` si un client web l'exige |
   | `KAIRO_MCP_SCOPES` | vide (Supabase ne lie aucune portée aux données ; omis = pas de `scope` demandé) |

   `PORT` est posé par Railway ; `KAIRO_MCP_HOST=::` est dans l'image.
5. **Domaine** `mcp.kairocareer.app` : domaine personnalisé du service sur Railway, puis CNAME chez
   Spaceship vers la cible indiquée par Railway ; attendre le certificat.
6. **Vérifier** : `curl https://mcp.kairocareer.app/healthz` ;
   `curl https://mcp.kairocareer.app/.well-known/oauth-protected-resource/mcp` ;
   `curl -i -X POST https://mcp.kairocareer.app/mcp -H 'content-type: application/json' -d '{}'` → 401 + défi.
   Puis Ben : `claude mcp add --transport http kairo-web https://mcp.kairocareer.app/mcp` (flux OAuth
   dans le navigateur), `/mcp` → outils listés ; Claude Desktop et claude.ai (connecteur personnalisé).
7. **Avant toute ouverture** : skill `prelaunch` (phase 3), relecture sécurité § 14.

## 9. Décisions prises sans Ben

| Décision | Pourquoi | Réversible |
|---|---|---|
| `aud` = ressource OU `client_id` présent (et aucune autre URL dans `aud`) ; `strict` en option | Supabase pose `aud: "authenticated"` ; le `client_id` distingue un jeton OAuth d'un jeton de session de l'app | oui (`KAIRO_MCP_AUDIENCE`) |
| `HS256` refusé | le projet signe en ES256 ; un secret partagé ne doit jamais suffire | — |
| Compte anonyme Supabase refusé | aucun abonnement possible, rien à lire | oui |
| `server/discover` anonyme, tout le reste exige un jeton (y compris `initialize`) | ARCHITECTURE § 7.2.1 ; un client legacy reçoit le 401 dès l'ouverture et lance OAuth | — |
| Paywall vérifié à la méthode (pas au 401) | un compte sans abonnement doit lire pourquoi, pas recevoir une boucle OAuth | oui |
| Seau mémoire TOUJOURS devant `rate_limit_hit`, une ligne en base par appel (pas par unité de coût) | rafale gratuite, heure partagée ; le coût ne pèse que localement | oui |
| `mcp_call` 600/h, `mcp_write` 60/h | un agent fait des dizaines d'appels par conversation ; une écriture confirmée par la personne est rare | oui (`update rate_limit_rule`) |
| Sessions : 30 min, 20 par compte, 1 000 au total, autre `sub` → 404 | borne la mémoire, empêche le détournement d'une session | oui |
| `Host` sans port dans la liste = tout port | derrière le proxy Railway, `Host` n'a pas de port ; en local il en a un | — |
| Métadonnées RFC 9728 aussi sur `/.well-known/oauth-protected-resource` (racine) | clients qui sondent la racine avant le chemin | — |
| Requête legacy sans session ni `initialize` → 400 (comportement du SDK) | spec 2025-11-25 d'un serveur à sessions ; le moderne couvre le sans-état | oui |
| `jose` déclarée en dépendance directe (^6.2.13) | importée par `verify.ts` ; transitive du SDK jusque-là (fragile) | — |
| Numéro de migration 181 | écrite en 180 ; renumérotée en phase 3 (180 pris par une branche locale `research_programs`, 185 par `leviers` #87 → `mcp_task` en 186) | oui |
