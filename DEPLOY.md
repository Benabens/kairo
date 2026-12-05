# Déploiement Kairo — Vercel (front) + GitHub Actions (scraper) + Railway (workers)

Production : **https://app.kairocareer.app** (adresse principale depuis le
09/10/2026, main `9c60300` ; projet Vercel `app`, équipe
`abensurbenjamin-6315s-projects`). Les anciennes adresses
`kairo-career.vercel.app` et `app-liart-one-13.vercel.app` restent sur le projet :
l'app les redirige en 308 vers la principale, sauf `/api/*` et `/auth/*` (webhook
Stripe de test, liens de connexion déjà envoyés). La landing est un autre projet
(`kairo-stage`, https://kairocareer.app). Déployé avec `./deploy.sh`.
Fonctions en **dub1** (Dublin, `app/vercel.json`) : la région de Supabase
(eu-west-1) — en iad1, chaque lecture traversait l'Atlantique.

| Brique | Où | Comment ça se déploie |
|---|---|---|
| Front Next.js (`app/`) | Vercel, projet `app` | `./deploy.sh` depuis la racine (CLI uniquement — **pas d'intégration Git** : un push sur `main` ne déploie rien) |
| Scraper / alertes, passe saison, sauvegarde, veille des modèles | Railway, projet `kairo`, services cron `kairo-scan`, `kairo-season`, `kairo-backup`, `kairo-models-watch` (créés par Cowork après la fusion de la PR infra-cron) | suivent `main` comme les workers ; services, horaires, variables : `docs/CRONS.md`. Les workflows GitHub du même nom = secours manuel |
| Workers `kairo-llm-worker` et `kairo-apply` | Railway, projet `kairo` | seuls, à chaque push sur `main` qui touche `scraper/**` (voir « Railway » plus bas) |
| Base + auth | Supabase `ealoldcwufvzytyhonpi` | migrations `supabase/migrations/`, **appliquées par Cowork seulement**. En prod au 09/10 : 001-028, 030-036, 040, 041, 050, 051, 070, 071, 072, 080, 081, 083, 084, 087 |
| Landing | Vercel, projet `kairo-stage` | `mockups/landing/v3/publish.sh` sur la branche `landing-v3` (hors de ce guide) |

**Avant de créer quoi que ce soit** (projet Railway ou Vercel, base, enregistrement
DNS) : lister l'existant et relire `CLAUDE.md` § « Stack et infra ». Tout ce que ce
guide décrit existe déjà.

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
| `NEXT_PUBLIC_SITE_URL` | posée par `deploy.sh` | adresse principale : base des URLs absolues (Open Graph, lien magique sans en-tête Origin). Valeur de `.env.local` si renseignée, sinon `PROD_SITE_URL` de `deploy.sh` (`https://app.kairocareer.app`) |
| `LLM_BASE_URL` · `LLM_MODEL` · `LLM_MODEL_FALLBACK` · `LLM_API_KEY` | optionnelles | Capture du Réseau (Gemini, exception documentée dans `docs/LLM-ROUTING.md`) ; `LLM_API_KEY` sensible |
| `SENTRY_DSN` | optionnelle | suivi des erreurs côté serveur (`docs/OBSERVABILITY.md`) ; inerte si absente |
| `KAIRO_LEGACY_HOSTS` | posée par `deploy.sh` si `LEGACY_REDIRECT_HOSTS` n'est pas vide | anciennes adresses qui redirigent (308) vers l'adresse principale (`docs/DOMAIN.md` § 5) |
| `STRIPE_SECRET_KEY` · `STRIPE_WEBHOOK_SECRET` · `BILLING_RPC_SECRET` · `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` | optionnelles | paiement (`docs/BILLING.md`). En mode test au 09/10 ; en live, elles viennent de `scripts/setup-stripe-live.sh` (marqueur `KAIRO_STRIPE_LIVE`), plus de `.env.local` |
| `KAIRO_APPLY_PROFILE_KEY` | optionnelle | chiffre les réponses sensibles du profil candidat (`docs/APPLY-CLOUD.md`) ; même valeur que sur Railway |
| `RESEND_API_KEY` · `KAIRO_MAIL_FROM` | optionnelles | e-mail de confirmation de commande ; attendent le domaine Resend (`docs/DOMAIN.md` § 3) |
| `KAIRO_UNSUB_SECRET` | posée à la main, **pas** par `deploy.sh` | signe le lien « Ne plus recevoir » du résumé du jour (`/desinscription`, `/api/alerts/unsubscribe`) ; MÊME valeur que sur Railway `kairo-digest` (Bitwarden `kairo`) : `vercel env add KAIRO_UNSUB_SECRET production --sensitive`. Absente : tout lien signé est refusé (« lien non valable ») ; côté Railway, sans elle le résumé n'a ni lien signé ni en-tête et renvoie à Réglages |
| `TURNSTILE_SITE_KEY` | optionnelle | CAPTCHA de `/login` (clé de site, publique) ; va de pair avec le réglage Supabase (`docs/ABUSE-LIMITS.md`) |
| `ANTHROPIC_API_KEY` | à ne pas poser | encore dans la liste blanche de `deploy.sh`, mais Vercel n'appelle aucun LLM : la clé vit sur Railway (`docs/LLM-WORKER.md`) |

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
`https://app.kairocareer.app`.

## Changer d'adresse (domaine custom, nouveau sous-domaine)

Fait deux fois : le 01/10/2026 vers `kairo-career.vercel.app`, puis le 09/10/2026 vers `app.kairocareer.app` (`kairocareer.app` tout court est la landing). La marche complète de la seconde (DNS Spaceship, Resend, Supabase, Google, Stripe) est dans `docs/DOMAIN.md` ; état à tout moment : `scripts/domain/check.sh`. Même marche pour une prochaine adresse :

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

État au 09/10/2026 (réglé par Cowork et Ben dans la console, non relu d'ici : l'API
publique ne montre pas ces réglages) : *Site URL* = `https://app.kairocareer.app` ;
les callbacks `…/auth/confirm` (lien magique) et `…/auth/callback` (Google) de
`app.kairocareer.app` et des deux anciennes adresses figurent dans les *Redirect
URLs* Supabase (et `http://localhost:3005/…` pour le dev). Celles de
`kairocareer.app` (la landing) ne servent plus : à retirer. Le callback du lien
magique accepte les deux formes (`token_hash` recommandé, ou `code` PKCE).

Reste à faire au 09/10, côté consoles (`docs/DOMAIN.md`) :
- **Resend** : domaine `kairocareer.app` + 4 enregistrements DNS (SPF, MX, DKIM,
  DMARC) — absents, seuls points rouges de `check.sh`.
- **Google OAuth** : origine `https://app.kairocareer.app` sur le client « Kairo »,
  et écran de consentement à publier (en statut « Test », seul Ben peut se
  connecter avec Google) — `docs/AUTH-GOOGLE.md`.
- **Ben** : se reconnecter une fois sur la nouvelle adresse (une session est liée
  à l'adresse).

## Secrets et variables GitHub Actions (scraper)

Avec les services cron Railway, ces secrets ne servent plus qu'au secours manuel (`gh workflow run …`) : les
tâches planifiées lisent les variables de leurs services Railway (`docs/CRONS.md` § Variables).

```bash
gh secret set SUPABASE_URL               # posé
gh secret set SUPABASE_SERVICE_ROLE_KEY  # posé — le scraper écrit en base avec la service-role
gh secret set ANTHROPIC_API_KEY          # veille hebdomadaire des modèles (models-watch.yml). ABSENT aujourd'hui
gh secret set SUPABASE_DB_URL            # sauvegarde nocturne (backup.yml). ABSENT aujourd'hui
gh variable set BACKUP_AGE_RECIPIENT     # clé publique age de la sauvegarde. ABSENTE aujourd'hui
gh secret set RESEND_API_KEY             # envoi réel des alertes (sinon simulées dans les logs)
gh secret set KAIRO_ALERT_TO             # destinataire des alertes
gh secret set JSEARCH_API_KEY            # source JSearch (optionnel)
gh variable set KAIRO_APP_URL --body https://app.kairocareer.app            # lien dans les alertes (posé le 09/10)
gh variable set KAIRO_MAX_NEW_SCORES / KAIRO_MAX_RESCORE_STALE            # plafonds de scoring (optionnel)
```

État au 09/10/2026 (historique) : secrets `SUPABASE_URL` et `SUPABASE_SERVICE_ROLE_KEY`, variable
`KAIRO_APP_URL`. Rien d'autre. Conséquences : le scan ingère avec les règles seules
(score vide, la notation suit par la file `llm_job`) ; **`backup.yml` échoue chaque
nuit depuis le 08/10 : il n'y a pas de sauvegarde** (`docs/BACKUP.md`) ; la veille des
modèles (lundi) ne peut rien comparer.

## Scoring : local gratuit vs CI/prod

Depuis le 26/09 le backend est **routé par utilisateur** (`docs/LLM-ROUTING.md`) : le propriétaire
passe TOUJOURS par son abonnement Claude Code (`claude-cli`, sur son Mac, session isolée), un
utilisateur externe par les crédits API (`sdk`). Plus aucun `--backend` en dur : les scripts
appellent `routing.resolve_for_user()` ; `--backend mock` sert aux tests.

| | Propriétaire (Mac de Ben) | Externes (serveur) |
|---|---|---|
| Backend | `claude-cli` — binaire Claude Code déjà connecté, **isolé** (1 220 tokens de contexte par appel au lieu de 41 939, aucun hook) | `sdk` : API Claude via `ANTHROPIC_API_KEY` (variable Railway), Message Batches (moitié prix), quotas par plan, plafond global |
| Qui note | file `llm_job` consommée par `llm_worker.py --backend claude-cli --once` (LaunchAgent `com.ben.kairo-llm-worker`, toutes les 30 min) et `nightly_update.sh` (08:30) | service Railway `kairo-llm-worker` (`llm_worker.py --backend sdk`, en continu, `docs/LLM-WORKER.md`) |
| Le CI | ingère avec les règles seules (`score.py --backend none`) puis **enfile** un `rescore` pour le propriétaire s'il reste des offres sans score (`llm_enqueue.py rescore --if-unscored`) | n'appelle aucun LLM : la clé n'est pas un secret du dépôt |
| L'app (Vercel) | **jamais d'appel LLM** : modifier l'intitulé ou les mots-clés enfile un `rescore` (RPC `llm_job_enqueue`, idempotent) ; Réglages → « Notation par l'IA » affiche l'état | idem, backend décidé en SQL (`llm_backend_for`) |
| À la main | `cd scraper && uv run python rescore.py --limit 300` (reprise après Ctrl-C), `deadlines_llm.py --limit 200`, `requirements.py` — tous routés vers la CLI, budget global de 2 appels en parallèle (1 sur batterie) | — |
| Re-scoring complet | `uv run python llm_enqueue.py rescore --confirm-mass-rescore` (le worker enchaîne les passes) ou `nohup ./rescore_all.sh &` (journal `/tmp/kairo-rescore-all.log`) | jamais en CI |

Le front déployé n'appelle **aucun** LLM (sauf la Capture du Réseau, exception documentée).
Modèle des nouvelles notes : `claude-haiku-5-5` depuis le 08/10 (`scraper/scoring/models.py`
fait foi ; veille hebdomadaire `docs/MODELS.md`). Un changement de modèle ne renote pas
l'existant. Détail : `docs/LLM-ROUTING.md`.

## Railway (workers)

**Un seul projet : `kairo`**, identifiant `048a0378-e586-4674-bb07-f25b156f9c88`, créé le
07/10/2026, région EU West, environnement `production`. Un second projet « kairo »
(`5dc4a317…`) a été créé par erreur le 09/10 par une conversation qui ignorait le premier ;
Ben l'a supprimé. Ne jamais en recréer un : lister d'abord (`railway list` ou le connecteur).

| Service | Rôle | État au 09/10 |
|---|---|---|
| `kairo-llm-worker` | IA des comptes non propriétaires (`docs/LLM-WORKER.md`) | en service, `claude-haiku-5-5`, plafond `KAIRO_SPEND_CAP_USD` = 50 $ / mois |
| `kairo-apply` | Candidater dans le cloud : préparation et essai à blanc (`docs/APPLY-CLOUD.md`) | en service, **envoi réel fermé** (`KAIRO_APPLY_SEND_ENABLED` ≠ 1) |

Les deux suivent `main` avec *Watch Paths* = `scraper/**` : la fusion du 09/10 (PR #16,
app seulement) a été ignorée par Railway, ils tournent sur `4f327cd` (07/10). C'est le seul
endroit, avec les secrets GitHub et le Mac de Ben, où vit la clé `service_role`.

Clés posées le 07/10. Pour les reposer ou changer la clé Claude du worker :
`bash scripts/setup-railway-secrets.sh` (lancé par Ben ; lit les fichiers locaux gitignorés,
demande la clé Claude en saisie masquée, n'affiche aucune valeur ; pose aussi la clé de profil
candidat dans Vercel).

## Staging (environnement de test, gratuit)

Mis en place le 05/12/2026 (chantier analytics-hygiene, `docs/plans/analytics-hygiene.md`). Rien de payant.

| Pièce | Où | État |
|---|---|---|
| Base | projet Supabase gratuit `kairo-staging` (`zuhndkoyaukaycmezzir`, eu-west-1), toutes les migrations du dépôt, `kairo_config` : inscriptions et paywall ouverts | **en pause** depuis le 05/12 : il est dans la MÊME organisation que la prod, dont le quota d'egress (compté par organisation) est dépassé — Supabase coupe alors tous ses projets, et chaque test de staging mangerait le quota de la prod. À déplacer dans une organisation à part (voir plus bas) |
| App | preview Vercel du projet `app` (variables « Preview » = base de staging, `KAIRO_ALLOW_TEST_BILLING=1`, jamais la clé service), alias **https://kairocareer-staging.vercel.app** | derrière la protection SSO de Vercel (se connecter à Vercel pour l'ouvrir) |
| Paiement | Stripe **test** du compte Kairo (`acct_1UegX0…`) | clé de test à créer (Ben) ; la clé de test rangée dans Bitwarden appartient au compte Benabens/Cortex, jamais à utiliser ici |
| E-mails d'auth | aucun : l'offre gratuite refuse nos gabarits sans SMTP à soi ; on se connecte par un lien généré (`login-link.mjs`) | — |

Scripts (`scripts/staging/`, tous refusent la référence de prod) :

```bash
scripts/staging/migrate.sh [--list]      # migrations manquantes → staging (registre kairo_staging.applied)
scripts/staging/auth.sh                  # adresse du site + redirections (config.toml)
scripts/staging/sql.sh "select …"        # une requête sur staging
scripts/staging/preview.sh [révision]    # preview Vercel + alias kairocareer-staging.vercel.app
set -a; source ~/.config/kairo/staging-app.env; set +a
node scripts/staging/login-link.mjs moi+essai@example.com   # lien de connexion, aucun e-mail envoyé
```

La CLI Supabase passe par un dossier de lien hors dépôt (`~/.config/kairo/staging-link`) : le lien prod du
dépôt n'est jamais touché. Clés de staging : `~/.config/kairo/staging-app.env` et `staging-keys.json` (600,
hors dépôt) — à ranger dans Bitwarden (`kairo`, préfixe `STAGING_`) par Ben. Le secret interne du webhook de
paiement de staging (`BILLING_RPC_SECRET`) est propre à staging (base + Vercel Preview).

**Projet en pause** : il se rendort après 7 jours sans activité ; `supabase projects restore`, ou le dashboard,
le réveille (rien n'est perdu).

**Le déplacer dans sa propre organisation** (quota d'egress séparé de la prod) : Ben crée une organisation
gratuite « Kairo staging » dans le dashboard ; puis un projet gratuit dedans, et
`KAIRO_STAGING_REF=<nouvelle réf> scripts/staging/migrate.sh && … auth.sh`, nouvelles clés dans
`staging-app.env`, variables Preview de Vercel (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`,
`BILLING_RPC_SECRET`) reposées, `scripts/staging/preview.sh`. L'offre gratuite autorise deux projets actifs : la
prod et staging, l'ancien restant en pause.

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

Toujours depuis un **worktree propre**, à jour de `origin/main`. `deploy.sh` exige
`app/.env.local`. Sans ce fichier (session qui ne doit pas le copier), les
déploiements du 04/10 et du 09/10 ont été faits par `vercel link` puis
`vercel deploy --prod`, en posant à la main les seules variables non secrètes que le
script aurait changées, et en refaisant ses contrôles un par un.

Retour arrière : `cd app && vercel rollback` (déploiement précédent) ou
`vercel promote <url-de-déploiement>`.

## Après un déploiement — vérifications manuelles

- `https://app.kairocareer.app/` sans session → page « Connexion ».
- `curl -sI https://app.kairocareer.app/login | grep -i x-vercel-id` → `…::dub1::…` (région des fonctions ; `deploy.sh` le vérifie).
- `scripts/domain/check.sh` : les deux anciennes adresses affichent « → 308 app.kairocareer.app », la landing répond 200.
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

- **« Ce lien a déjà été utilisé… »** au clic sur le bouton de `/auth/confirm` :
  lien déjà servi, expiré (une heure), ou remplacé par un lien demandé ensuite.
  Le code du dernier e-mail reçu marche (`/login`, « J'ai déjà un code »).
  Gabarits : `node scripts/auth/email-templates.mjs` (lecture seule) doit dire
  « forme sûre » pour chacun (`docs/EMAIL.md`).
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
