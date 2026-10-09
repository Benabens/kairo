# Déploiement Kairo — Vercel (front) + GitHub Actions (scraper)

Production : **https://kairo-career.vercel.app** (adresse principale depuis le
01/10/2026 ; projet Vercel `app`, équipe `abensurbenjamin-6315s-projects`).
L'ancienne adresse **https://app-liart-one-13.vercel.app** reste servie par le
même déploiement (liens, favoris, webhook Stripe). Déployé avec `./deploy.sh`.
Fonctions en **dub1** (Dublin, `app/vercel.json`) : la région de Supabase
(eu-west-1) — en iad1, chaque lecture traversait l'Atlantique.

| Brique | Où | Comment ça se déploie |
|---|---|---|
| Front Next.js (`app/`) | Vercel | `./deploy.sh` depuis la racine (CLI uniquement — **pas d'intégration Git** : un push sur `main` ne déploie rien) |
| Scraper / scoring / alertes (`scraper/`) | GitHub Actions | `.github/workflows/scrape.yml`, cron 06:00 UTC + `workflow_dispatch` — se met à jour au push |
| Base + auth | Supabase `ealoldcwufvzytyhonpi` | migrations `supabase/migrations/` (001→010 appliquées) |

## Ce qui tourne en production (et pourquoi c'est sûr)

- **Auth réelle** : magic link Supabase ou Google. Tant que les inscriptions sont
  fermées (`KAIRO_SIGNUP_OPEN` absent — le défaut), seule l'adresse `ALLOWED_EMAIL`
  entre : vérifiée côté serveur à l'envoi du lien (`app/src/app/login/actions.ts`), au
  retour du lien (`auth/confirm`, `auth/callback`), à chaque requête (middleware), et
  le trigger `kairo_signup_allowlist` refuse tout autre compte en base. Ouvrir les
  inscriptions = la base d'abord (`kairo_config.signup_open`), puis `KAIRO_SIGNUP_OPEN=1`
  (`docs/TENANCY.md` § 7, `docs/TENANCY-RUNBOOK.md`). Chaque compte ne lit que ses
  lignes (RLS `user_id = auth.uid()`, migrations 030-036).
- **Lectures et écritures** passent par le client serveur lié aux cookies
  (`supabase-server.ts` : clé anon + session) → la RLS n'autorise que
  `authenticated`. Sans session, PostgREST ne renvoie rien.
- **Bypass dev inerte** : `devAuthEnabled()` et `createDevServiceSupabase()`
  renvoient `false`/`null` dès que `NODE_ENV === "production"` (posé par
  `next build`/Vercel), quelle que soit la valeur de `DEV_SKIP_AUTH`. Vérifié
  le 16/09 : `next start` avec `DEV_SKIP_AUTH=true` et `Host: localhost`
  redirige quand même `/`, `/inbox`, `/pipeline`, `/reglages` et `/api/scan`
  vers `/login` (307).
- **Service-role jamais côté client** : seule `supabase-dev.ts` (module
  `server-only`) la lit, la variable n'est pas `NEXT_PUBLIC_`, et la clé est
  absente des bundles (`grep` sur `.next/static` et `.next/server` : 0
  occurrence). Elle n'est **pas non plus sur Vercel** (voir plus bas).
- Les URL uniques de déploiement (`app-xxxx-….vercel.app`) sont derrière le SSO
  Vercel (*Deployment Protection*) ; le domaine de production, lui, est public
  et c'est l'app qui garde la porte.

## Variables d'environnement Vercel (production)

Poussées par `./deploy.sh` depuis `app/.env.local`, **liste blanche
explicite** — rien d'autre ne part. Chaque nom correspond à un usage réel
dans `app/src`.

| Variable | Requise | Usage |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | oui | client Supabase (navigateur, serveur, middleware) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | oui | clé publique — ne lit rien sans session (RLS `authenticated`) |
| `ALLOWED_EMAIL` | oui | adresse du propriétaire : seule à entrer tant que les inscriptions sont fermées (alignée avec le trigger d'inscription) |
| `KAIRO_SIGNUP_OPEN` | optionnelle | `1` = l'app propose l'inscription à tous et laisse entrer tout compte. Absente ou `0` = fermé. N'ouvre rien seule : la base a son verrou (`kairo_config.signup_open`) |
| `GITHUB_TOKEN` | optionnelle | bouton « Scanner maintenant » : dispatch du workflow. Serveur seulement, stockée *sensitive* sur Vercel (illisible après dépôt) |
| `GITHUB_REPO` | optionnelle | dépôt visé par le dispatch (défaut dans le code : `Benabens/kairo`) |
| `NEXT_PUBLIC_SITE_URL` | posée par `deploy.sh` | adresse principale : base des URLs absolues (Open Graph, lien magique sans en-tête Origin). Valeur de `.env.local` si renseignée, sinon `PROD_SITE_URL` de `deploy.sh` (`https://kairo-career.vercel.app`) |
| `LLM_BASE_URL` · `LLM_MODEL` · `LLM_MODEL_FALLBACK` · `LLM_API_KEY` | optionnelles | Capture du Réseau (Gemini, exception documentée dans `docs/LLM-ROUTING.md`) ; `LLM_API_KEY` sensible |
| `SENTRY_DSN` | optionnelle | suivi des erreurs côté serveur (`docs/OBSERVABILITY.md`) ; inerte si absente |
| `KAIRO_LEGACY_HOSTS` | posée par `deploy.sh` si `LEGACY_REDIRECT_HOSTS` n'est pas vide | anciennes adresses qui redirigent (308) vers l'adresse principale (`docs/DOMAIN.md` § 5) |

**Exclues explicitement** (jamais poussées, et *retirées* de production si
elles y traînent) :

| Variable | Pourquoi |
|---|---|
| `DEV_SKIP_AUTH` | contournement d'auth dev. Inerte sous `NODE_ENV=production`, mais un flag de bypass n'a rien à faire dans la config d'un hôte de prod |
| `VERCEL_OIDC_TOKEN` | jeton local écrit par `vercel env pull`, pas une configuration |
| `SUPABASE_SERVICE_ROLE_KEY` | bypass RLS. Le front ne l'utilise **que** pour le bypass dev (`supabase-dev.ts`, qui renvoie `null` en prod) : inutile sur Vercel, donc absente. Sa place : secrets GitHub Actions (scraper) et `app/.env.local` (scripts locaux) |

**Variables système Vercel** utilisées par le code (`app/src/lib/site-url.ts`) :
`VERCEL_PROJECT_PRODUCTION_URL` (domaine de prod, stable) puis `VERCEL_URL`
(URL unique du déploiement). Elles sont injectées automatiquement tant que
« Automatically expose System Environment Variables » reste activé dans les
réglages du projet (c'est le défaut). Elles ne servent plus que de repli :
`NEXT_PUBLIC_SITE_URL` est posée, `og:url` et `og:image` pointent sur
`https://kairo-career.vercel.app`.

## Changer d'adresse (domaine custom, nouveau sous-domaine)

Passage à `app.kairocareer.app` (l'app ; `kairocareer.app` tout court est la landing) : marche complète (DNS Spaceship, Resend, Supabase, Google, Stripe) dans `docs/DOMAIN.md`. `deploy.sh` porte déjà ces valeurs : ne pas le lancer avant que `scripts/domain/check.sh` soit vert sur le bloc « App ».

Fait le 01/10/2026 pour `kairo-career.vercel.app` ; même marche pour un domaine custom.

1. Ajouter le domaine dans Vercel (Project → Settings → Domains).
2. `PROD_SITE_URL` dans `deploy.sh` (l'ancienne adresse passe dans
   `LEGACY_SITE_URLS`, et dans `LEGACY_REDIRECT_HOSTS` si elle doit rediriger
   vers la nouvelle) et `SITE_URL` dans `app/src/lib/legal.ts`, puis
   `./deploy.sh` : la variable part en production et les vérifications se font
   sur la nouvelle adresse.
3. Supabase → Authentication → URL Configuration : *Site URL* =
   `https://<domaine>`, et ajouter `https://<domaine>/auth/confirm` aux
   *Redirect URLs* (sinon le lien magique retombe sur le Site URL).
4. `gh variable set KAIRO_APP_URL --body https://<domaine>` : lien vers l'app
   dans les alertes email du scraper (`scraper/alerts.py`).

État au 01/10/2026 (réglé par Cowork, non relu d'ici : l'API publique ne montre pas
la liste) : *Site URL* = `https://kairo-career.vercel.app` ; les
callbacks `…/auth/confirm` (lien magique) et `…/auth/callback` (Google) des DEUX
adresses (`kairo-career` et `app-liart-one-13`) figurent dans les *Redirect URLs*
Supabase (et `http://localhost:3005/auth/confirm`
+ `http://localhost:3005/auth/callback` pour le dev). Le callback du lien magique
accepte les deux formes (`token_hash` recommandé, ou `code` PKCE). Activation de
Google (identifiants à saisir par Ben) : `docs/AUTH-GOOGLE.md`.

## Secrets et variables GitHub Actions (scraper)

```bash
gh secret set SUPABASE_URL               # posé
gh secret set SUPABASE_SERVICE_ROLE_KEY  # posé — le scraper écrit en base avec la service-role
gh secret set ANTHROPIC_API_KEY          # scoring LLM en CI (--backend sdk). ABSENT aujourd'hui
gh secret set RESEND_API_KEY             # envoi réel des alertes (sinon simulées dans les logs)
gh secret set KAIRO_ALERT_TO             # destinataire des alertes
gh secret set JSEARCH_API_KEY            # source JSearch (optionnel)
gh variable set KAIRO_APP_URL --body https://kairo-career.vercel.app        # lien dans les alertes
gh variable set KAIRO_MAX_NEW_SCORES / KAIRO_MAX_RESCORE_STALE            # plafonds de scoring (optionnel)
```

État au 16/09/2026 : seuls `SUPABASE_URL` et `SUPABASE_SERVICE_ROLE_KEY` sont
posés. **Sans `ANTHROPIC_API_KEY`, chaque run cron ingère les nouvelles offres
avec un score vide** (jamais inventé, jamais dégradé) — voir ci-dessous.

## Scoring : local gratuit vs CI/prod

Depuis le 26/09 le backend est **routé par utilisateur** (`docs/LLM-ROUTING.md`) : le propriétaire
passe TOUJOURS par son abonnement Claude Code (`claude-cli`, sur son Mac, session isolée), un
utilisateur externe par les crédits API (`sdk`). Plus aucun `--backend` en dur : les scripts
appellent `routing.resolve_for_user()` ; `--backend mock` sert aux tests.

| | Propriétaire (Mac de Ben) | Externes (serveur) |
|---|---|---|
| Backend | `claude-cli` — binaire Claude Code déjà connecté, **isolé** (1 220 tokens de contexte par appel au lieu de 41 939, aucun hook) | `sdk` : API Claude via `ANTHROPIC_API_KEY` (secret Actions), Message Batches (moitié prix), quotas par plan |
| Qui note | file `llm_job` consommée par `llm_worker.py --backend claude-cli --once` (LaunchAgent `com.ben.kairo-llm-worker`, toutes les 30 min) et `nightly_update.sh` (08:30) | `llm_worker.py --backend sdk --once` en fin de `scrape.yml`, inactif sans clé |
| Le CI | ingère avec les règles seules (`score.py --backend none`) puis **enfile** un `rescore` pour le propriétaire s'il reste des offres sans score (`llm_enqueue.py rescore --if-unscored`) | même run ; les jobs sdk des externes sont consommés sur place |
| L'app (Vercel) | **jamais d'appel LLM** : modifier l'intitulé ou les mots-clés enfile un `rescore` (RPC `llm_job_enqueue`, idempotent) ; Réglages → « Notation par l'IA » affiche l'état | idem, backend décidé en SQL (`llm_backend_for`) |
| À la main | `cd scraper && uv run python rescore.py --limit 300` (reprise après Ctrl-C), `deadlines_llm.py --limit 200`, `requirements.py` — tous routés vers la CLI, budget global de 2 appels en parallèle (1 sur batterie) | — |
| Re-scoring complet | `uv run python llm_enqueue.py rescore --confirm-mass-rescore` (le worker enchaîne les passes) ou `nohup ./rescore_all.sh &` (journal `/tmp/kairo-rescore-all.log`) | jamais en CI |

Le front déployé n'appelle **aucun** LLM. Migrations 016 (file) / 017 (Stripe) / 018 (progression,
usage, RPC d'enfilement) appliquées ; `docs/LLM-ROUTING.md` pour le détail.

## (Re)déployer

```bash
vercel login            # une fois par machine (device flow, dans TON terminal)
./deploy.sh             # depuis la racine du dépôt
./deploy.sh --dry-run   # montre ce qui serait poussé/retiré, sans appel Vercel
./deploy.sh --skip-env  # variables laissées telles quelles, déploiement seul
```

Le script : refuse de tourner sans session Vercel ou sans les variables
obligatoires ; pousse la liste blanche (`--force`, `GITHUB_TOKEN` en
*sensitive*) ; retire les variables interdites ; `vercel deploy --prod` ;
puis vérifie sur le domaine de prod que `/`, `/inbox`, `/pipeline`,
`/reglages` et `POST /api/scan` redirigent vers `/login` (307) et que
`/login` répond 200. Il écrit le domaine dans `.vercel-url.txt` (ignoré).

Le projet est lié par `app/.vercel/project.json` (non versionné) ; sur une
machine neuve, `vercel link` proposera le projet `app` existant.

Retour arrière : `cd app && vercel rollback` (déploiement précédent) ou
`vercel promote <url-de-déploiement>`.

## Après un déploiement — vérifications manuelles

- `https://kairo-career.vercel.app/` sans session → page « Connexion ».
- `curl -sI https://kairo-career.vercel.app/login | grep -i x-vercel-id` → `…::dub1::…` (région des fonctions ; `deploy.sh` le vérifie).
- Demander le lien avec `ALLOWED_EMAIL` → mail reçu → retour sur `/`
  avec les vraies données ; une autre adresse → « Cette adresse n'est pas
  autorisée sur ce Kairo. ».
- « Continuer avec Google » : actif une fois le fournisseur activé dans
  Supabase (sinon bouton désactivé + message) ; un autre compte Google →
  « Ce compte n'est pas autorisé sur ce Kairo. ».
- Console navigateur vide d'erreurs ; favicon sombre (`/logo/favicon.svg`),
  `og:image` absolu (`/logo/og.png`).
- Bouton « Scanner maintenant » → toast « Scan lancé sur GitHub Actions »
  (sinon le message explique : token absent, ou GitHub a refusé).

## Dépannage

- **« Lien invalide ou expiré »** au clic sur le mail : callback absent des
  *Redirect URLs* Supabase, ou lien ouvert dans un autre navigateur avec le
  template `code` (préférer le template `token_hash`).
- **« Session expirée ou invalide »** : refresh token réellement révoqué ou
  jeton illisible ; les cookies `sb-*` ont été purgés. Se reconnecter. Depuis
  le 26/09, un 401 PostgREST « JWT issued at future » (décalage d'horloge
  Auth ↔ PostgREST, PGRST303) ne déconnecte PLUS : la lecture est réessayée
  (~3 s) et le jeton vérifié localement avant toute purge
  (`app/src/lib/data-server.ts`, `auth-retry.ts`, tests `npm test`).
- **« Le service de connexion ne répond pas »** (`?error=network`) : Supabase
  injoignable au moment du rafraîchissement ; la session est conservée,
  recharger plus tard.
- **`og:url` pointe sur localhost** : variables système Vercel non exposées
  (réglage du projet) — ou poser `NEXT_PUBLIC_SITE_URL`.
- **`./deploy.sh` : « Non connecté à Vercel »** : `vercel login` puis relancer.
- **URL `app-xxxx-….vercel.app` demande un login Vercel** : normal
  (*Deployment Protection*) ; utiliser le domaine de production.
