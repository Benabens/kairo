# Kairo MCP v2 — conformance (phase 3, ARCHITECTURE.md § 14.3 et § 14.6)

> Session du 26/10/2026, branche `mcp-v2-integration`. Rien n'est déployé, aucune migration appliquée.
> Spec lue à la source : `modelcontextprotocol/modelcontextprotocol` (`schema/2026-07-28/schema.ts`,
> `schema/2025-11-25/schema.ts`, `docs/specification/2026-07-28/{basic/index, basic/patterns/mrtr,
> basic/transports/streamable-http, basic/versioning}.mdx`), `modelcontextprotocol/ext-tasks`
> (`specification/2026-07-28/tasks.md`), suite officielle `@modelcontextprotocol/conformance`.

## 1. Ce qui est testé, et comment

| Fichier | Rôle |
|---|---|
| `src/conformance/legacy-2025-11-25.test.mts` | 2025-11-25 avec le **client officiel du SDK** (`Client` 1.32.1) : stdio en processus réel + `StreamableHTTPClientTransport`. Chaque résultat passe les schémas Zod du client ; `structuredContent` est validé par le client contre l'`outputSchema` publié. 14 tests × 2 transports. |
| `src/conformance/moderne-2026-07-28.test.mts` | 2026-07-28 sans `initialize`, JSON-RPC brut (le SDK ne parle pas 2026) : stdio (une ligne par message) + HTTP (POST + en-têtes). 18 tests en stdio, 23 en HTTP. |
| `src/conformance/_banc.mts` | registre RÉEL découvert + base d'écriture en mémoire + 3 capacités de banc (`banc_erreur`, `banc://erreur/{code}`, `banc_executeur`) |
| `src/conformance/_stdio-server.mts`, `_http.mts`, `_wire.mts` | serveur stdio enfant, serveur HTTP réel (JWT signé par un JWKS local, vrai résolveur + paywall), clients des deux ères (délai de 10 s : un enfant qui plante fait échouer, ne pend pas) |
| `src/conformance/serve-suite.mts` | entrée de TEST pour la suite officielle : HTTP réel sur le banc, **sans jeton** (la suite ne sait pas en présenter) |
| `.github/workflows/ci-mcp.yml` | CI : `npm ci` + `npm run verify` dans `mcp/`, Node 22, filtrée sur `mcp/**` |

Mesure : `npm run verify` vert, **372 tests** (dont 69 de conformance), ~1 s de plus par fichier de conformance
(démarrage du serveur stdio enfant compris).

## 2. Matrice exigence × transport × ère

✅ testé et conforme · ❌ non conforme · n.a. sans objet. Entre crochets : section de spec.

| Exigence | stdio 2025-11-25 | HTTP 2025-11-25 | stdio 2026-07-28 | HTTP 2026-07-28 |
|---|---|---|---|---|
| `initialize` : capacités tools / resources / prompts / completions / extensions (tasks, ui), serverInfo, instructions [lifecycle] | ✅ | ✅ | n.a. (pas d'initialize) | n.a. |
| `server/discover` sans initialize : versions, capacités, instructions, cache 1 h `public`, serverInfo en `_meta` [server/discover] | n.a. | n.a. | ✅ | ✅ (+ anonyme) |
| `ping` [utilities/ping] | ✅ | ✅ | n.a. (retiré en 2026) ¹ | ✅ -32601 / 404 |
| `tools/list` : schémas 2020-12 valides (ajv), `outputSchema`, 4 annotations, ordre stable, `_meta.ui.resourceUri` → ressource `ui://` listée [server/tools, ext-apps] | ✅ | ✅ | ✅ | ✅ |
| `tools/call` lecture : `structuredContent` validé par le client [server/tools] | ✅ | ✅ | ✅ | ✅ |
| Écriture + élicitation acceptée / refusée, rien d'écrit au refus [client/elicitation] | ✅ `elicitation/create` | ✅ `elicitation/create` | ✅ MRTR | ✅ MRTR |
| `resources/list`, `templates/list`, `read` (dont vue `text/html;profile=mcp-app`) [server/resources] | ✅ | ✅ | ✅ | ✅ |
| `prompts/list`, `prompts/get` (ressource embarquée) [server/prompts] | ✅ | ✅ | ✅ | ✅ |
| `completion/complete` (prompt et modèle de ressource) [utilities/completion] | ✅ | ✅ | ✅ | ✅ |
| Outil inconnu -32602, méthode inconnue -32601 [basic] | ✅ | ✅ | ✅ | ✅ (404) |
| Ressource introuvable : -32002 (legacy) / -32602 (2026) avec `data.uri` [resources › errors, SEP-2164] | ✅ | ✅ | ✅ | ✅ |
| Version inconnue ou legacy en `_meta` → -32022 `{supported, requested}` [versioning] | n.a. | n.a. | ✅ | ✅ (400) |
| `_meta` sans `clientCapabilities` → -32602 [basic › Per-request protocol fields] | n.a. | n.a. | ✅ | ✅ (400) |
| En-tête 2026 sans `_meta` dans le corps → -32602 / 400 | n.a. | n.a. | n.a. | ✅ |
| `Mcp-Method` / `Mcp-Name` incohérents ou absents, `MCP-Protocol-Version` absent → 400 -32020 ; `Mcp-Name` base64 [streamable-http › Server Validation] | n.a. | n.a. | n.a. | ✅ |
| `resultType` sur chaque résultat, `serverInfo` en `_meta` [basic › Result] | n.a. | n.a. | ✅ | ✅ |
| `ttlMs` / `cacheScope` : listes 300 000 `private`, `resources/read` selon la définition, rien sur `tools/call` [utilities/caching] | n.a. | n.a. | ✅ | ✅ |
| MRTR : `input_required` + `inputRequests` (formulaire) + `requestState` ; réponse manquante → reposée ; retour → `complete` [patterns/mrtr] | n.a. | n.a. | ✅ | ✅ |
| MRTR : `requestState` altéré / autres arguments → **erreur JSON-RPC** -32602 | n.a. | n.a. | ✅ | ✅ |
| MRTR : `requestState` d'un autre compte → refusé | n.a. | n.a. | n.a. (un processus = un compte) | ✅ |
| Client sans élicitation → -32021 `requiredCapabilities` [basic › Per-request protocol fields] | n.a. ² | n.a. ² | ✅ | ✅ (400) |
| Tasks : `CreateTaskResult` à plat, `tasks/get` input_required → `tasks/update` → working → completed ; refus → completed ; `tasks/cancel` → cancelled [ext-tasks] | n.a. (2026 seulement) | n.a. | ✅ | ✅ |
| Tasks : `tasks/*` sans l'extension → -32021 ; id inconnu → -32602 ; client sans l'extension → MRTR synchrone | n.a. | n.a. | ✅ | ✅ (400) |
| Tasks : `Mcp-Name` = `taskId` vérifié [ext-tasks › Routing Headers] | n.a. | n.a. | n.a. | ✅ |
| Erreurs Kairo : `isError` + `_meta["app.kairocareer/error"]` sur `tools/call` ; -32010…-32014 ailleurs [ARCHITECTURE § 9] | ✅ | ✅ | ✅ | ✅ |
| Aucun champ 2026 (`resultType`, `ttlMs`, `cacheScope`, `serverInfo`, `requestState`, `inputRequests`, `execution`) dans une réponse legacy (messages BRUTS inspectés) | ✅ | ✅ | n.a. | n.a. |

¹ En stdio, `ping` est servi par le `Server` du SDK quelle que soit l'ère (inoffensif ; 2026 l'a retiré).
² 2025-11-25 n'a pas -32021 : un client legacy sans élicitation reçoit `isError` `client_incompatible` (inchangé).

## 3. Suite de conformance officielle

`@modelcontextprotocol/conformance` existe (dépôt `modelcontextprotocol/conformance`, npm `0.1.16`,
`0.2.0-alpha.12` = seule version à scénarios 2026-07-28). Installée dans `/tmp/mcp-conf` (jamais dans
`mcp/package.json`), lancée contre `serve-suite.mts` (HTTP seulement : la suite ne pilote pas un serveur stdio).

**Résultats finaux (après correctifs)** — `--suite all` : 127 vérifications réussies, 69 en échec ;
`--requirements 2026-07-28` : 108 / 61 ; `--requirements 2025-11-25` : 44 / 23. **Toutes les validations
de format sur le fil (`wire-schema-valid`, 66 messages inspectés) passent dans les deux ères.**

Les échecs restants n'ont pas de bug derrière :

- **Banc de référence absent (≈ 60)** : la suite appelle les outils, prompts et ressources de son serveur
  d'exemple « everything » (`test_simple_text`, `test_input_required_result_*`, `slow_compute`,
  `json_schema_2020_12_tool`, `test://static-text`…). Notre serveur rend correctement « outil inconnu »
  -32602 / « ressource introuvable ». Les exigences qu'ils visent sont couvertes par nos suites (§ 2).
- **Capacité non annoncée** : `logging/setLevel`, `resources/subscribe` → -32601 (correct : `logging` et
  `subscribe` ne sont pas annoncés ; le Logging MCP est déprécié, listes statiques).
- **Avertissements SSE legacy** (`server-sse-priming-event`, `server-sse-retry-field`, recommandés pour la
  reprise) : flux SSE du SDK sans magasin d'événements ; pas de reprise de flux servie.
- `json-schema-2020-12`, `http-custom-header-server-validation` : outils de référence absents (nos
  schémas 2020-12 sont validés par ajv ; aucun outil ne publie `x-mcp-header`, donc aucun `Mcp-Param-*`).

Réussis notamment : `server-initialize`, `server-session-lifecycle`, `server-stateless` (hors outils de
référence), `tools-list`, `resources-list`, `prompts-list`, `completion-complete`, `caching` (8/8),
`http-header-validation` (14/14), `sep-2164-resource-not-found`, `dns-rebinding-protection`,
`input-required-result-{unsupported-methods, ignore-extra-params, validate-input}`.

## 4. Écarts trouvés et corrigés

| Écart (trouvé par) | Fichier | Avant | Après |
|---|---|---|---|
| `_meta` 2026 sans `clientCapabilities` accepté (suite officielle, `sep-2575-request-meta-invalid-missing-client-capabilities`) | `core/protocol.ts` (`resolveClient`), `transport/http/modern.ts` | servi comme `{}` | -32602 ; HTTP 400 avant l'authentification |
| En-tête `MCP-Protocol-Version: 2026-07-28` sur un corps sans `_meta` (suite officielle, `…-missing-meta`, `…-missing-protocol-version`) | `transport/http/handler.ts` | 400 -32020 | 400 -32602 (requête 2026 malformée, basic › Per-request protocol fields) |
| Client moderne sans élicitation face à un outil qui doit demander (spec basic : « MUST return -32021 » ; demande du module B n° 2) | `core/engine.ts` (`interactive`, `callTool`) | `isError` `client_incompatible` | erreur JSON-RPC -32021 `{ requiredCapabilities: { elicitation: { form: {} } } }`, HTTP 400 ; legacy inchangé |
| `requestState` refusé rendu en `isError` (suite officielle, `sep-2322-reject-tampered-state` : « did not return a JSON-RPC error ») | `core/engine.ts` (`interactive`) | `isError` `entree_invalide` | -32602 `{ kairo: { code: "entree_invalide" } }` sur `tools/call`, `prompts/get`, `resources/read` |
| `data.uri` absent sur ressource introuvable (SHOULD, `sep-2164-data-uri`) | `core/engine.ts`, `core/errors.ts` (`toMcpError(…, extra)`) | `data: { kairo }` | `data: { uri, kairo }` (-32002 legacy, -32602 2026) |
| `Mcp-Name` des `tasks/*` non vérifié (ext-tasks « Routing Headers ») | `transport/http/headers.ts` | ignoré | doit valoir `params.taskId`, sinon 400 -32020 |
| Banc de la suite : Origin locale refusée (`localhost-host-valid-accepted`) | `conformance/_http.mts` (configuration du banc, pas un bug) | 403 | origines `http://127.0.0.1:<port>` / `localhost` admises en mode suite |

Tests mis à jour en conséquence (nouveau comportement, mêmes garanties « rien d'écrit ») :
`core/engine.test.mts`, `extensions/tasks.test.mts`, `transport/http.test.mts`,
`capabilities/tools/ecriture-moteur.test.mts` (fichier de test seulement ; aucun `capabilities/tools/*.ts` touché).
Docs : `docs/http.md` § 2, `ARCHITECTURE.md` § 8.

## 5. Écarts restants (non corrigés ici)

1. **MRTR avant la tâche** (`sep-2663-mrtr-synchronous-before-task-creation`, SHOULD de ext-tasks) : la
   confirmation de `preparer_candidature` vit DANS la tâche (`input_required` → `tasks/update`), parce que
   le moteur appelle `interceptToolCall` avant `interactive()`. Corriger demande de changer l'ordre dans
   `core/engine.ts` ET le contrat de `extensions/tasks.ts` (module B, docs/ecriture.md § 5.1) : chantier à
   part, pas un correctif de conformance.
2. **`taskSupport: "required"` → -32021** (`sep-2663-server-returns-missing-capability-when-required`) :
   sans objet aujourd'hui (aucun outil `required`) ; le moteur n'a pas de chemin pour ce cas.
3. **`execution.taskSupport`** encore publié en moderne alors que la v2 de ext-tasks ne le définit plus
   (objet ouvert : la suite l'accepte). Le retirer touche `core/engine.ts` (`publishTool`) et le test
   `extensions/tasks.test.mts` ; laissé en l'état.
4. **`ping` en stdio moderne** : répondu par le SDK au lieu de -32601 (2026 l'a retiré). Inoffensif.
5. **Reprise de flux SSE legacy** (avertissements) : nécessiterait un `EventStore` du SDK, inutile tant
   que les sessions legacy vivent sur une seule instance.
6. **Vrais clients** (Claude Code, Claude Desktop, claude.ai) : non testés ici (Ben, ARCHITECTURE § 14.3).

## 5 bis. Phase 9 (15/11/2026, branche `mcp-lancement`)

**Suite officielle rejouée** (même version, même banc, 50 outils) : `--suite all` 127 / 69,
`--requirements 2026-07-28` 108 / 61, `--requirements 2025-11-25` 44 / 23 — identique au 26/10 ;
`wire-schema-valid` 59 / 0. Les échecs sont toujours ceux du § 3 (outils de référence absents,
`subscriptions/listen` sauté faute de `listChanged`). Aucun écart nouveau.

**Sonde publique sans jeton** (`scripts/public-probe.mjs`, nouveau) contre `https://mcp.kairocareer.app/mcp`
le 15/11 : **20 / 20**. Vérifie : `/healthz` ; PRM (`resource`, `authorization_servers`, CORS) sur le
chemin et à la racine ; 401 + `WWW-Authenticate: Bearer resource_metadata=…` ; `invalid_token` sur un
jeton bidon ; `nosniff` + HSTS ; aucun détail interne dans le corps 401 ; Origin étrangère → 403 ; Host
étranger → 403/404 ; corps > 1 Mo → 413 ; `text/plain` → 415 ; JSON cassé → 400 ; GET / DELETE / PUT →
405 `Allow: POST` ; `server/discover` 2026 anonyme servi ; `tools/list` 2026 sans jeton → 401 ;
`Mcp-Method` contredit → -32020 ; `_meta` sans `clientCapabilities` → -32602 ; version inconnue → -32022.
Contre le banc local (mode ouvert, sans authentification) : 16 / 20, les 4 écarts attendus (pas de 401,
ressource `mcp.test`).

**Charge légère** (`src/conformance/charge.test.mts`, dans `verify`) : vrai serveur HTTP, vrai
vérificateur JWT, quota câblé comme `http-server.ts`.
- 50 `tools/call` concurrents : 50 × 200, chaque réponse porte l'id de sa requête (aucun mélange) ;
- 10 vagues de 50 (`meilleures_offres`) : tas mesuré après GC entre la 2ᵉ et la 10ᵉ vague < 15 Mo
  (pas de fuite par requête) ;
- seau local de 30 sans recharge : 50 lectures concurrentes → exactement 30 servies, 20 `quota_depasse` ;
- plafond `mcp_write` en base simulé à 20 : 50 écritures confirmées concurrentes → exactement 20 notes
  écrites, 30 refusées, `rate_limit_hit('mcp_write')` appelé 50 fois.

**Taille de `tools/list`** (50 outils, mesuré avant l'arrivée de `regle_entreprise` par `main`) : 218 038 → 181 427 octets sans élicitation (schéma de sortie de
l'aperçu publié en forme compacte, note `confirme` raccourcie) ; 158 861 avec élicitation. Ce que le modèle
lit vraiment (descriptions + schémas d'entrée) : ≈ 61 Ko avec élicitation, ≈ 75 Ko en mode argument ; les
`outputSchema` (≈ 84 Ko) servent au client, pas au contexte du modèle.

**Outils par transport** : `ToolDefinition.transports` (nouveau). `ajouter_capture` n'est servi qu'en
stdio (fichier local) : absent de `tools/list` en HTTP, et un appel direct rend `isError` `indisponible`
avec la marche à suivre (app ou MCP local), avant validation et quota.

Restent à faire par Ben (non automatisable ici) : brancher le connecteur dans claude.ai, Claude Desktop
et Claude Code, et `scripts/oauth-probe.mjs` (S3) avec un vrai compte (§ 5, point 6).

## 6. Rejouer

```bash
# nos suites (incluses dans verify)
npx --prefix mcp tsx --test mcp/src/conformance/legacy-2025-11-25.test.mts mcp/src/conformance/moderne-2026-07-28.test.mts

# suite officielle (réseau npm requis ; jamais dans package.json)
npm install --prefix /tmp/mcp-conf @modelcontextprotocol/conformance@0.2.0-alpha.12
npx --prefix mcp tsx mcp/src/conformance/serve-suite.mts 3939      # autre terminal
node /tmp/mcp-conf/node_modules/@modelcontextprotocol/conformance/dist/index.js server \
  --url http://127.0.0.1:3939/mcp --requirements 2026-07-28 -o /tmp/mcp-conf/res
#   puis --requirements 2025-11-25, ou --suite all (extensions Tasks comprises)

# sonde publique sans jeton (prod, lecture seule ; aucun compte ni secret)
node mcp/scripts/public-probe.mjs                     # ou --mcp http://127.0.0.1:3939/mcp (banc)

# charge légère locale (incluse dans verify)
npx --prefix mcp tsx --test mcp/src/conformance/charge.test.mts
```
