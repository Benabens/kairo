# Mise en service du MCP HTTP public — checklist pour Cowork

> Écrite le 26/10/2026 (phase 4, branche `mcp-v2-public`). **Rien n'est fait** : aucune migration
> appliquée, aucun service, aucun DNS, aucun réglage Supabase. Chaque étape se vérifie avant la
> suivante, et chacune a son retour arrière (§ 10). Une étape qui échoue : on s'arrête et on revient
> en arrière, on ne « continue pas pour voir ».
>
> Références : `mcp/docs/http.md` (transport, variables), `mcp/docs/s3.md` (jeton restreint),
> `mcp/SECURITY-REVIEW.md`. Projet Supabase `ealoldcwufvzytyhonpi`, projet Railway `kairo`
> (`048a0378-e586-4674-bb07-f25b156f9c88`, EU West), app `https://app.kairocareer.app`.

## 0. Avant de commencer

- [ ] La PR `mcp-v2-public` est fusionnée, CI verte ; `git worktree list` et `gh pr list` relus.
- [ ] Skill **`prelaunch`** lancée sur le dépôt (MCP HTTP + page de consentement) : aucun bloquant.
- [ ] Feu vert explicite de Ben pour l'ouverture (le MCP HTTP est un nouveau point d'entrée public).

## 1. Répétition locale (jamais la prod)

```bash
cd scraper && ./tests/pg/embedded.sh reset          # applique 001 → 187 sur un Postgres local
export KAIRO_TEST_DB_URL=postgresql://postgres@127.0.0.1:54329/postgres
psql "$KAIRO_TEST_DB_URL" -X -v ON_ERROR_STOP=1 -f ../mcp/sql/181_mcp_rate_limit.test.sql   # → OK 181_mcp_rate_limit
psql "$KAIRO_TEST_DB_URL" -X -v ON_ERROR_STOP=1 -f ../mcp/sql/186_mcp_task.test.sql         # → OK 186_mcp_task
psql "$KAIRO_TEST_DB_URL" -X -v ON_ERROR_STOP=1 -f ../mcp/sql/187_mcp_token_role.test.sql   # → OK 187_mcp_token_role
uv run pytest tests/test_paywall_db.py tests/test_safeupdate_db.py -q                        # mcp_task et 187 compris
cd ../mcp && npm test                                                                          # suites SQL non ignorées
```

- [ ] Les trois `OK …` s'affichent, pytest et `npm test` verts. (La 187 n'a été testée que sur
  PGlite 18.6 par la session ; c'est ici qu'elle passe sur un vrai Postgres.)
- [ ] **Banc du pre-request devant un VRAI PostgREST connecté en `authenticator`** :
  `mcp/docs/repetition-2026-10-27.md` § 6 → `BANC 187 VERT`. Obligatoire : la répétition du 27/10
  a trouvé que la 187 d'origine refusait toutes les requêtes anon et service_role (corrigé, § 3 du
  même rapport) ; le contrôle « Ben ouvre l'app » ci-dessous ne l'aurait pas vu.

## 2. Migrations en production : 181, 186, puis 187 (Cowork)

Dans cet ordre, une à la fois :

- [ ] **181** `mcp_rate_limit` (deux règles de `rate_limit_rule`) — sans risque.
- [ ] **186** `mcp_task` (table par compte, RLS, paywall).
- [ ] **187** `mcp_token_role` — **elle branche une fonction pre-request sur TOUTES les requêtes
  PostgREST de l'app**. Juste après l'avoir appliquée :
  - [ ] Ben ouvre l'app (Inbox, une fiche, Réglages) : tout se charge. Sinon : retour arrière § 10.2
    immédiatement (deux lignes SQL), puis on cherche.
  - [ ] Les requêtes **service_role** et **anon** passent aussi (l'app connectée ne les montre pas) :
    journaux PostgREST (Supabase › Logs › API) sans 403 / 42501 sur les workers dans les 15 min
    qui suivent, et `railway logs --service kairo-llm-worker` sans erreur de permission.
  - [ ] Vérification en base (SQL editor) :
    ```sql
    select rolname, rolcanlogin, rolinherit from pg_roles where rolname = 'kairo_mcp';      -- f, f
    select setconfig from pg_db_role_setting s join pg_roles r on r.oid = s.setrole
     where r.rolname = 'authenticator';                         -- contient pgrst.db_pre_request=public.kairo_pre_request
    select count(*) from kairo_private.mcp_proof;              -- 0 (normal à ce stade)
    ```
- [ ] `supabase migration list --linked` : 181, 186, 187 enregistrées.
- [ ] Après la 181 (et toute modification de règle) : redémarrer `kairo-mcp` s'il tourne déjà
  (portée absente gardée en cache, SECURITY-REVIEW S20).

## 3. Preuve du serveur MCP (secret partagé service ↔ base)

Sur le Mac de Ben (le secret ne va QUE dans Railway ; Supabase ne reçoit que son empreinte) :

```bash
SECRET=$(openssl rand -base64 32)
printf %s "$SECRET" | openssl dgst -sha256 -binary | xxd -p -c 64   # → <empreinte hex, 64 caractères>
```

- [ ] SQL editor (prod) :
  `insert into kairo_private.mcp_proof (sha256, note) values (decode('<empreinte hex>', 'hex'), 'kairo-mcp 2026-10');`
- [ ] Garder `$SECRET` pour l'étape 6 (variable `KAIRO_MCP_DB_PROOF`), et une copie dans le vault
  « Comptes & accès (sensible) ». Jamais dans un fichier du dépôt ni dans un journal.

## 4. Hook « Customize Access Token » (Supabase › Authentication › Hooks)

- [ ] **Add hook** → *Customize Access Token (JWT) Claims* → type **Postgres** → schéma `public` →
  fonction `kairo_mcp_access_token_hook` → activer.
- [ ] Ben se déconnecte de l'app puis se reconnecte (lien magique ou Google) : la connexion marche,
  l'app se charge. (Le hook ne touche pas un jeton sans `client_id`.) Sinon : désactiver le hook
  (§ 10.3), rien d'autre à faire.
- [ ] L'extension Chrome et le MCP stdio de Ben marchent toujours (même raison).

## 5. App : page de consentement (déploiement normal de l'app)

- [ ] Déployer l'app de `main` (autodéploiement Cowork, jamais `deploy.sh` en parallèle) :
  elle contient `/oauth/consent` et Réglages › Applications connectées. Sans le serveur OAuth, la
  section dit « Aucune application connectée » ; rien d'autre ne change.
- [ ] `https://app.kairocareer.app/oauth/consent` sans identifiant → « Demande d'accès incomplète »
  (connecté) ou renvoi vers /login (déconnecté).

## 6. Serveur OAuth (Supabase › Authentication › OAuth Server)

- [ ] **URL Configuration** : *Site URL* = `https://app.kairocareer.app` (déjà le cas depuis le 09/10 ;
  le vérifier : le chemin d'autorisation s'y ajoute).
- [ ] **OAuth Server** : *Enable* ; *Authorization Path* = **`/oauth/consent`** ;
  *Dynamic Client Registration* = **activé** (Claude Code, Desktop et claude.ai s'enregistrent seuls ;
  CIMD non proposé par Supabase au 26/10). Clés de signature asymétriques (ES256) : déjà le cas.
- [ ] *Redirect URLs* (URL Configuration) : **rien à ajouter**. Les adresses de retour des clients
  OAuth sont enregistrées par chaque client (DCR), à l'identique, sans joker ; la liste des
  Redirect URLs ne concerne que la connexion à l'app (`https://app.kairocareer.app/auth/callback`,
  déjà présente). Si un jour le DCR est coupé : créer les clients à la main (Authentication › OAuth
  Apps) avec leurs adresses exactes — Claude Code : `http://localhost:<port>/callback` ;
  claude.ai : l'adresse de retour de ses connecteurs (`https://claude.ai/api/mcp/auth_callback`, à
  confirmer dans sa doc le jour J).
- [ ] Vérifier :
  `curl -s https://ealoldcwufvzytyhonpi.supabase.co/.well-known/oauth-authorization-server/auth/v1 | jq .issuer,.registration_endpoint`
  → l'émetteur `…/auth/v1` et une adresse d'enregistrement.

## 7. Service Railway `kairo-mcp`

Lister d'abord, ne rien créer en double : `railway status`, `railway service list` dans le projet
**existant** `kairo`. S'il existe déjà un `kairo-mcp` : le réutiliser.

- [ ] Créer le service depuis `Benabens/kairo`, branche `main` : *Root Directory* `/mcp`, *Config file*
  `/mcp/deploy/railway.json` (Dockerfile `deploy/Dockerfile`, une instance, région EU West).
- [ ] Variables (jamais de service_role : le serveur refuse de démarrer avec) :

  | Variable | Valeur |
  |---|---|
  | `KAIRO_SUPABASE_URL` | `https://ealoldcwufvzytyhonpi.supabase.co` |
  | `KAIRO_SUPABASE_ANON_KEY` | clé anon / publishable (celle de l'app) |
  | `KAIRO_MCP_STATE_KEY` | `openssl rand -base64 32` (stable : ne pas la régénérer à chaque déploiement) |
  | `KAIRO_MCP_DB_PROOF` | le `$SECRET` de l'étape 3 (≠ `KAIRO_MCP_STATE_KEY`) |
  | `KAIRO_MCP_PUBLIC_URL` | `https://mcp.kairocareer.app/mcp` |
  | `KAIRO_MCP_ALLOWED_ORIGINS` | vide (clients hors navigateur ; claude.ai appelle depuis ses serveurs) |
  | `KAIRO_MCP_SCOPES` | vide |
  | `KAIRO_MCP_AUDIENCE` | non posée (`client-id`) : Supabase ne reporte pas `resource` dans `aud` |

  `PORT` est posé par Railway ; `KAIRO_MCP_HOST=::` est dans l'image.
- [ ] Journal de démarrage : `Kairo MCP (HTTP) prêt` avec le nombre d'outils du registre (51 au 15/11 ;
  `tools/list` en HTTP en montre 50 : `ajouter_capture` est réservé au stdio). Un `ConfigError` nomme
  la variable fautive.

## 8. Domaine `mcp.kairocareer.app`

- [ ] Railway › service `kairo-mcp` › Settings › Networking › *Custom Domain* :
  `mcp.kairocareer.app` → Railway affiche la cible CNAME (et un TXT de vérification s'il en demande un).
- [ ] **Spaceship** (DNS de `kairocareer.app`) : enregistrement `CNAME`, hôte `mcp`, valeur = la cible
  Railway, TTL court (5 min) ; le TXT si Railway l'a demandé. Ne toucher à aucun autre
  enregistrement (landing, app, Resend : DKIM, DMARC, `send`).
- [ ] Attendre le certificat (Railway : « Active »). `dig +short mcp.kairocareer.app` → la cible.

## 9. Test de bout en bout

1. Sans jeton :
   ```bash
   curl -s https://mcp.kairocareer.app/healthz                                         # 200
   curl -s https://mcp.kairocareer.app/.well-known/oauth-protected-resource/mcp | jq   # resource + authorization_servers
   curl -si -X POST https://mcp.kairocareer.app/mcp -H 'content-type: application/json' -d '{}' | head -5
   # → 401 + WWW-Authenticate: Bearer resource_metadata="https://mcp.kairocareer.app/.well-known/oauth-protected-resource/mcp"
   ```
2. **Sonde S3** (Ben, sur son Mac ; affiche une adresse à ouvrir, puis « Autoriser l'accès ») :
   ```bash
   node mcp/scripts/oauth-probe.mjs --supabase https://ealoldcwufvzytyhonpi.supabase.co \
     --anon <clé anon> --mcp https://mcp.kairocareer.app/mcp
   ```
   Attendu : `OK` partout (jeton `role kairo_mcp`, PostgREST et RPC refusés en direct, Storage vide,
   MCP accepté) et la ligne `INFO 5.` (statut de `/auth/v1/user`) à reporter dans
   SECURITY-REVIEW.md (s3.md § 5). Puis révoquer « Kairo sonde S3 » dans Réglages › Applications
   connectées. **Un seul ÉCHEC = on n'ouvre pas** (§ 10).
3. Claude Code (Ben) :
   ```bash
   claude mcp add --transport http kairo-web https://mcp.kairocareer.app/mcp
   ```
   puis `/mcp` → *Authenticate* → navigateur → connexion Kairo → page de consentement (nom
   « Claude Code », retour vers `localhost`) → *Autoriser l'accès* → outils listés ; demander « mes
   meilleures offres », puis une écriture (« ajoute X à ma Wishlist ») : la confirmation est posée,
   rien n'est écrit sans elle.
4. Claude Desktop et claude.ai (connecteur personnalisé, même adresse) : même parcours.
5. Réglages › Applications connectées : les clients autorisés apparaissent ; *Révoquer* l'un d'eux →
   au plus tard une heure après, ce client reçoit 401 et repasse par le consentement.
6. Un compte de test **sans abonnement** : la page de consentement dit « réservé aux abonnés » et
   n'offre que *Refuser* ; le client reçoit `access_denied`.

## 10. Retour arrière (par couche, de la plus récente à la plus ancienne)

1. **Fermer l'accès public** : supprimer le domaine personnalisé du service (ou mettre le service à
   0 instance). Plus rien n'entre ; l'app n'est pas touchée.
2. **Pre-request** (si l'app casse après la 187) :
   ```sql
   alter role authenticator reset pgrst.db_pre_request;
   notify pgrst, 'reload config';
   ```
   L'app revient à l'état d'avant immédiatement ; les jetons OAuth restreints ne lisent alors plus
   rien (rôle sans droit) — fermé, pas ouvert.
3. **Hook** : Authentication › Hooks → désactiver « Customize Access Token ». Attention : ensuite,
   un jeton OAuth émis est de nouveau un jeton `authenticated` complet — **couper aussi le serveur
   OAuth (4.) si le pre-request n'est plus là**. Avec le pre-request en place, il reste refusé par
   PostgREST (défense en profondeur), mais Storage le laisserait passer.
4. **Serveur OAuth** : Authentication › OAuth Server → *Disable*. Les clients ne peuvent plus
   obtenir de jeton.
5. **Migration 187 entière** : `supabase/rollback/187_mcp_token_role_down.sql` (après 3 et 4).
6. 186 / 181 : `delete from public.rate_limit_rule where scope in ('mcp_call','mcp_write');` ;
   la 186 n'a de retour que par sa propre note de migration (table vide si rien n'a tourné).
7. DNS : supprimer le CNAME `mcp` chez Spaceship.

Après chaque étape qui change la prod : le signaler dans la réponse à Cowork (qui met à jour
`claude/kairo-contexte.md`) avec la date et ce qui a été vérifié en direct.
