# Chantier observabilité — surveillance et alertes (05/12/2026)

Brief Cowork du 05/12 (tâche cl-20261205-231733-94b4). Branche `observabilite`, worktree
`worktrees/observabilite`. Doc de domaine : `docs/OBSERVABILITY.md`.

## Objectif

Ben est prévenu par e-mail, sans sondage coûteux, quand un service casse : plantage ou
redémarrage en boucle, cron raté ou jamais lancé, pic d'erreurs, dépense IA à 80 % / 100 % du
plafond, webhook Stripe en échec, file de jobs qui grossit, site ou MCP injoignable.

## Critère de fin (vérifiable)

1. PR fusionnée, CI verte, `prelaunch` passé, app + Railway déployés.
2. Sentry reçoit un événement de test de chaque composant (app, MCP, workers Python, webhook
   Railway) et l'e-mail d'alerte arrive dans la boîte de Ben (vérifié par Gmail).
3. `kairo-models-watch` a de nouveau un horaire, et un run hors horaire est vu par Railway.
4. `docs/OBSERVABILITY.md` dit qui surveille quoi, où arrivent les alertes, comment tester.

## Inventaire (05/12, vérifié en direct)

| Composant | État | Note |
|---|---|---|
| Vercel `app` | OK | build prod Ready |
| Vercel `kairo-stage` (landing) | OK | 200 |
| `kairo-mcp` | OK | `/healthz` existe déjà, `/mcp` 401 sans jeton |
| `kairo-backup` | vert 4/4 nuits | |
| `kairo-sentinelle` | tourne chaque heure | étapes rouges sur le 402 Supabase (attendu) |
| `kairo-scan`, `kairo-season`, `kairo-digest` | **CRASHED depuis le 30/11** | cause = 402 `exceed_egress_quota` (base coupée jusqu'au 13/12, décision de Ben : pas de Pro) |
| `kairo-llm-worker` | **inactif depuis le 05/12 22:17** | `ANTHROPIC_API_KEY` VIDE sur Railway (présente le 02/12 23:55) — qui l'a vidée : inconnu → **décision de Ben** |
| `kairo-apply` | en sommeil (402) | |
| `kairo-models-watch` | **ne tournait plus depuis le 09/11** | `cronSchedule` disparu (la « réparation » du 15/11 / le redéploiement du 26/11 l'a perdu) ; et sa clé Anthropic (référence au worker) est vide |
| GitHub Actions | CI · MCP et Sentinelle actives ; le reste désactivé à la main | |

### Diagnostic (skill mp-diagnosing-bugs)

- Boucle de retour : `deploymentInstanceExecutions` (API Railway) par service + sonde
  `POST /rest/v1/rpc/kairo_owner_id` (statut seul).
- **models-watch** : config Railway sans `cronSchedule` (rouge) → horaire `23 5 * * 1` remis le
  05/12 (vert à la config). Le run du lundi échouera tant que la clé Anthropic est vide : c'est
  voulu, l'e-mail d'échec le dira.
- **« compte inconnu » dans `ingest.py`** (scan, saison) : PAS un bug de config. La sonde rend
  `402` : `db.owner_id()` avale l'erreur de service (`except Exception`) et retombe sur
  `ALLOWED_EMAIL` absent → `NoAccount`. Correctif : `owner_id` ne masque plus une base coupée
  (seule une fonction absente fait le repli) ; test de régression.
- **worker inactif** : la clé est vide, aucun e-mail ne l'a dit → désormais un événement Sentry
  « worker sdk inactif » au démarrage.

## Ce que permet l'offre gratuite (mesuré)

- Sentry org `benabens` (UE, `de.sentry.io`) : **1 seul moniteur cron** (le 2e est créé désactivé)
  et **1 seul moniteur uptime** (déjà pris par Cortex). → moniteur cron = `kairo-backup` ;
  disponibilité = la sentinelle (chaque heure) ; un 2e moniteur `kairo-scan` désactivé reste
  (suppression impossible sans jeton d'API Sentry : liste de Ben).
- Railway : jeton de projet impossible à créer depuis la CLI (« Not Authorized ») → la détection
  des crons « jamais lancés » par la sentinelle s'active quand Ben pose `RAILWAY_API_TOKEN`.

## Architecture retenue

Tout finit en **issue Sentry → règle d'alerte → e-mail à Ben** (dédoublonnage gratuit : une issue
par panne, e-mail à la 1re occurrence, à la régression, à la réapparition, et au pic > 20/h).

1. **Sentry** : projets `kairo-app` (Next.js, serveur seulement + relais `/api/client-error`),
   `kairo-mcp` (Node), `kairo-workers` (Python : worker LLM, apply, crons). Release = SHA git,
   environnement `production`, tag `service`. Filtrage : ni e-mail, ni corps, ni en-têtes, ni
   variables locales, ni paramètres d'URL.
2. **Webhook Railway** (`Deployment.crashed|failed|oom_killed`) → `POST /api/ops/railway`
   (secret dans l'URL) → issue Sentry par service et type d'événement.
3. **Dépense IA** : `check_global_cap` émet un avertissement Sentry à 80 % et une erreur à 100 %
   (empreinte par mois et palier → un e-mail par palier et par mois).
4. **File de jobs** : le worker regarde l'âge du plus vieux job en attente toutes les 15 min
   (une requête) ; > 60 min → issue Sentry.
5. **Stripe** : échec du webhook (signature, écriture) → issue Sentry ; Stripe écrit aussi au
   titulaire après des échecs répétés.
6. **Crons ratés** : sentinelle, étape `crons` (API Railway, si jeton) ; `kairo-backup` a en plus
   son moniteur Sentry (check-in par `nightly.sh`).
7. **Disponibilité** : sentinelle (landing, connexion, app) + `/healthz` du MCP et `/api/health`
   de l'app ajoutés.

## Étapes

- [x] 1. Inventaire + diagnostic (ci-dessus)
- [x] 2. Réparer models-watch (horaire)
- [x] 3. Sentry : projets, règles d'alerte, moniteur cron backup
- [x] 4. Code (PR 1) : scraper `ops_sentry.py` + correctif `owner_id` ; MCP `@sentry/node` ;
      app `/api/health`, `/api/ops/railway`, Stripe ; sentinelle étapes `crons` + `health` ;
      `nightly.sh` check-in ; docs
- [x] 5. Relecture du filtrage (mp-code-review, suites dans 37c71824), prelaunch (PRELAUNCH-AUDIT-2026-12-06.md, 0 🔴)
- [x] 6. Variables (Vercel, Railway, Bitwarden) : FAITES le 06/12 (DSN + KAIRO_OPS_WEBHOOK_SECRET dans Bitwarden, SENTRY_DSN + secret sur Vercel, SENTRY_DSN sur kairo-mcp et les 7 services Python via la variable partagée KAIRO_SENTRY_DSN_WORKERS, sans redéploiement) ; PR #226 fusionnée (a2e71cc9) + #229 (titres, release ; 114bb6e6), app déployée, kairo-mcp redéployé par Railway
- [x] 7. Webhook Railway créé ; alertes de test par canal, arrivée vérifiée dans Gmail (06/12 :
      webhook Railway, app, Stripe, MCP, workers, palier de dépense → e-mails Sentry reçus).
      Règle de notification `e5625f21-…` (créée par l'API `notificationRuleCreate`, secret jamais
      affiché). Le secret a tourné 2 fois (il s'était affiché dans `list-webhooks` puis
      `test-webhook` : NE PLUS utiliser ces deux outils sur ce webhook, ils impriment l'adresse) ;
      2 anciennes règles (`a05fa7c0-…`, `22ab80bc-…`) restent avec un jeton périmé (401), à supprimer
      par Ben. Tester par `curl` avec le secret de Bitwarden (docs/OBSERVABILITY.md).
- [x] 8. `docs/OBSERVABILITY.md`, `docs/CHANTIERS.md`, réponse Cowork

## À faire par Ben (liste tenue à jour)

- Décider pour `ANTHROPIC_API_KEY` vide sur `kairo-llm-worker` (remettre une clé = l'IA revient
  pour les abonnés ; `kairo-models-watch` la référence aussi).
- Railway → projet `kairo` → Settings → Tokens : jeton de projet (production) → `RAILWAY_API_TOKEN`
  sur `kairo-sentinelle` (crons « jamais lancés »).
- Railway → projet `kairo` → Settings → Webhooks : supprimer les 2 anciennes règles vers
  `/api/ops/railway` (jeton périmé, elles reçoivent 401) ; garder la plus récente (créée le 06/12
  vers 00:50).
- Sentry : jeton d'organisation (source maps de l'app, suppression du moniteur `kairo-scan`
  désactivé) → `SENTRY_AUTH_TOKEN` dans Bitwarden.
