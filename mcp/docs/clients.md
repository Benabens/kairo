# Clients du serveur HTTP : Claude, ChatGPT, les autres (16/11/2026)

Le serveur `https://mcp.kairocareer.app/mcp` parle MCP 2025-11-25 et 2026-07-28 ; l'autorisation est
celle de Supabase Auth (serveur OAuth 2.1 du projet). Ce qui suit dit ce qu'exige chaque client,
ce que nous publions, et ce qui dépend de Supabase. Lu le 16/11 : developers.openai.com/apps-sdk
(`build/auth`, `mcp-apps-in-chatgpt`, `app-submission-guidelines`), métadonnées publiques du projet
(`/.well-known/oauth-authorization-server/auth/v1`) et du serveur en ligne.

## 1. Ce que publie Kairo (à nous)

| Élément | Valeur | Vérifié |
|---|---|---|
| PRM RFC 9728 | `/.well-known/oauth-protected-resource/mcp` : `resource`, `authorization_servers` (Supabase), `bearer_methods_supported: ["header"]`, `resource_name: "Kairo"`, **`resource_documentation`** (ajouté ici) | `http-server.test.mts` ; en ligne avant cette branche : sans `resource_documentation` |
| 401 | `WWW-Authenticate: Bearer resource_metadata="…/oauth-protected-resource/mcp"` | en ligne le 16/11 |
| `scopes_supported` | **non publié** (`KAIRO_MCP_SCOPES` vide) : Kairo n'a pas de portée à lui ; ChatGPT demande alors les portées OIDC du serveur OAuth (`openid email profile`), que Supabase sait donner | choix gardé : publier des portées que Supabase ne contrôle pas serait mentir |
| Identité | `serverInfo` : `title: "Kairo"`, `description`, `websiteUrl` (page d'aide), `icons` (PNG 48/96/192/512 + SVG, fond plein) ; accueil `/`, `/favicon.ico`, `/icon*.png`, `/icon.svg`, `/apple-touch-icon.png` servis par le serveur | `engine.test.mts`, `annuaire.test.mts`, `http-server.test.mts`, `icons.test.mts` |
| Outils | 51 (50 en HTTP : `ajouter_capture` = stdio), chacun avec `title`, `readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint` explicites ; 19 lectures, 32 écritures | `conformance/annuaire.test.mts` |
| MCP Apps | `_meta.ui.resourceUri` + `ui/resourceUri` + **`openai/outputTemplate`** (alias lu par ChatGPT, ajouté ici) ; ressources `text/html;profile=mcp-app`, `_meta.ui.csp` vide (aucun domaine externe) | `apps.test.mts` |

## 2. ChatGPT (Apps SDK, mode développeur puis annuaire)

Ce qu'exige ChatGPT, et où on en est :

| Exigence ChatGPT | Supabase (16/11) | Conséquence |
|---|---|---|
| PRM + `WWW-Authenticate` | — | OK (à nous) |
| Métadonnées du serveur OAuth (RFC 8414 / OIDC) | publiées | OK |
| PKCE `S256` | `["S256","plain"]` | OK |
| **CIMD** (client_id = URL de métadonnées, préféré par ChatGPT) | **non annoncé** | ChatGPT retombe sur **DCR** (`registration_endpoint` publié) : marche, un client par connexion |
| **`iss` RFC 9207** dans la réponse d'autorisation | **non annoncé** | ChatGPT s'enregistre avec un retour par connecteur `https://chatgpt.com/connector/oauth/{callback_id}` au lieu de l'adresse stable `…/connector_platform_oauth_redirect`. Marche ; la page de consentement ne peut pas reconnaître ChatGPT à une adresse exacte (§ 4) |
| **`resource` RFC 8707** (audience du jeton = le serveur MCP) | **non annoncé** | le jeton n'est pas lié à `https://mcp.kairocareer.app/mcp` ; notre vérificateur accepte le jeton par `client_id` enregistré + rôle `kairo_mcp` (hook 187), pas par l'audience. Sûr chez nous (S3 : le jeton n'ouvre rien d'autre que le MCP sans la preuve du serveur), mais c'est Supabase qui devrait le porter |
| Portées | `openid profile email phone offline_access` | ChatGPT demande `openid email profile` : accordées |
| Rôle du jeton | hook 187 | **indépendant du client** : il donne `kairo_mcp` à tout jeton émis par le serveur OAuth (`client_id` présent), donc aussi à un client DCR de ChatGPT. Vérifié à la lecture de la 187 ; à confirmer en vrai par la sonde (`--as chatgpt`) |
| Écritures | — | ChatGPT n'a pas d'élicitation de formulaire : il reçoit l'argument `confirme` et l'aperçu (mode « argument »), ou rien en mode « aucune » (`docs/confirmation.md` § 6 bis). Il affiche lui-même une confirmation pour un outil `readOnlyHint: false` |

**À signaler à Supabase** (hors de notre portée) : CIMD, `iss` RFC 9207
(`authorization_response_iss_parameter_supported`), indicateurs de ressource RFC 8707 (`aud` = le
serveur MCP). Rien de bloquant pour ChatGPT aujourd'hui.

### Sonde (Cowork, pas contre la prod sans session)
```sh
cd mcp && node scripts/oauth-probe.mjs --as chatgpt   # retours ChatGPT, portées openid email profile
node scripts/oauth-probe.mjs --as claude              # retour https://claude.ai/api/mcp/auth_callback
```
Elle rapporte : S256, `iss` / CIMD (INFO), retours acceptés par le DCR, `iss` présent ou non dans la
réponse, `aud` et portées du jeton, rôle `kairo_mcp`, refus hors MCP. Un seul ÉCHEC = pas d'ouverture.

### Connecter ChatGPT (mode développeur, Ben)
(libellés de l'interface à revérifier au moment de le faire)
ChatGPT › Réglages › Apps et connecteurs › Paramètres avancés › **Mode développeur** ; puis
« Créer » : nom `Kairo`, adresse `https://mcp.kairocareer.app/mcp`, authentification OAuth. ChatGPT
découvre seul le serveur OAuth, s'enregistre (DCR) et ouvre la page de consentement de Kairo.

## 3. Claude (claude.ai, Desktop, mobile, Claude Code)
Retour `https://claude.ai/api/mcp/auth_callback` (et `claude.com`) : reconnu par la page de
consentement. Élicitation selon le client (Claude Code : oui ; claude.ai : argument `confirme`).
Fiche de l'annuaire : `docs/annuaire-claude.md`.

## 4. Pour l'app (brief B, `app/` hors de cette branche)
- **Page de consentement** : `RECOGNIZED_REDIRECTS` (`app/src/lib/oauth-consent.ts`) ne reconnaît
  que les adresses exactes de Claude. ChatGPT (sans `iss` chez Supabase) arrive avec
  `https://chatgpt.com/connector/oauth/<id>` : soit reconnaître le **préfixe**
  `https://chatgpt.com/connector/oauth/` + `…/connector_platform_oauth_redirect` (libellé
  « ChatGPT »), soit le laisser « non vérifié ». Recommandation : préfixe exact, `https` seul, sans
  `..` ni requête.
- **Réglages** : l'interrupteur « écrire sans confirmation » (table `mcp_preference`, 220).
