# Surveillance, alertes et journaux

Depuis le 05/12/2026 (chantier `observabilite`) : **toute panne finit en e-mail à Ben**, sans
sondage payant. Le moteur est Sentry (offre gratuite, région UE) : une panne = une *issue*, un
e-mail à sa première occurrence, à sa régression ou à sa réapparition, puis au pic (> 20 en 1 h).
Le reste (Railway, Stripe, la sentinelle) y aboutit ou écrit lui-même.

## Qui surveille quoi

| Panne | Qui la voit | Où arrive l'alerte |
|---|---|---|
| Erreur serveur de l'app (page, route, action) | `instrumentation.ts` → Sentry `kairo-app` | e-mail Sentry |
| Erreur d'écran chez un visiteur | `/api/client-error` → Sentry `kairo-app` | e-mail Sentry |
| Webhook Stripe en échec (signature refusée, abonnement non appliqué) | `api/billing/webhook` → Sentry `kairo-app` (`stripe-webhook`) | e-mail Sentry ; Stripe écrit aussi après des échecs répétés |
| Service Railway planté, build raté, manque de mémoire | webhook Railway → `/api/ops/railway` → Sentry `kairo-app` (`railway`, tag `service`) | e-mail Sentry ; **redémarrage en boucle** = pic > 20/h |
| Erreur du MCP HTTP (ligne `error` du journal, exception) | `mcp/src/observability/error-tracking.ts` → Sentry `kairo-mcp` | e-mail Sentry |
| Exception d'un worker Python ou d'une étape de cron | `scraper/ops_sentry.py` → Sentry `kairo-workers` (tags `service`, `etape`) | e-mail Sentry |
| Passe de cron rouge (scan, saison, résumé, veille, sauvegarde) | le cron lui-même (`cron.py`, `nightly.sh`, `models_watch_cron.py`) | e-mail « Échec : … » (Kairo ops) |
| Cron qui **ne tourne plus** (horaire perdu, créneau sauté) | sentinelle, étape `services` (API Railway) ; sauvegarde : moniteur Sentry `kairo-backup` | e-mail « Panne » de la sentinelle (2e échec de suite) ; e-mail Sentry si la nuit n'a pas battu |
| Site, app ou MCP injoignable | sentinelle (chaque heure) : landing, connexion, `/api/health`, `mcp…/healthz` | e-mail « Panne » / « Rétabli » |
| Dépense IA à 80 % puis 100 % du plafond (`KAIRO_SPEND_CAP_USD`, 50 $) | `routing.warn_spend` (appelé par `check_global_cap`) → Sentry `kairo-workers` (`ia-spend`, un par palier et par mois) | e-mail Sentry |
| File de jobs IA en retard (> 1 h sans être prise) | `llm_worker.watch_queue`, toutes les 15 min → Sentry (`llm-queue-late`) | e-mail Sentry |
| Worker IA inactif (clé Anthropic absente) | `llm_worker.main` au démarrage → Sentry (`worker-inactif`) | e-mail Sentry |

Les e-mails Sentry partent vers l'adresse du compte Sentry de Ben ; ceux de Kairo ops vers
`KAIRO_ALERT_TO`. Règles d'alerte (identiques sur les trois projets) : « nouvelle erreur,
régression ou réapparition » et « plus de 20 événements en 1 h ».

## Sentry

Org `benabens` (`de.sentry.io`). Trois projets : `kairo-app` (Next.js), `kairo-mcp` (Node),
`kairo-workers` (Python). Release = SHA git (`VERCEL_GIT_COMMIT_SHA`, `RAILWAY_GIT_COMMIT_SHA`),
environnement `production`. Erreurs seulement : ni traces, ni rejeu, ni profilage. Sans
`SENTRY_DSN`, chaque composant est inerte (dev, tests, CI, stdio du MCP).

- **App** : `SENTRY_DSN` dans `app/.env.local`, poussé par `deploy.sh`. Le navigateur ne charge
  pas Sentry (aucun script tiers, CSP inchangée) : le relais `/api/client-error` couvre le front.
  Source maps : pas encore (il faut un jeton d'organisation Sentry, à Ben).
- **MCP** : `SENTRY_DSN` sur le service Railway `kairo-mcp`. Pas d'OpenTelemetry de Sentry
  (`skipOpenTelemetrySetup`), aucune intégration automatique.
- **Workers** : `SENTRY_DSN` sur `kairo-llm-worker`, `kairo-apply`, `kairo-scan`, `kairo-season`,
  `kairo-digest`, `kairo-models-watch`, `kairo-backup`. Les étapes des crons passent par
  `python ops_sentry.py <script>` (même `__main__`, même sortie).
- **Moniteur cron** (offre gratuite : un seul) : `kairo-backup`, `40 2 * * *` UTC, marge 30 min,
  durée max 60 min ; battement par `scripts/backup/nightly.sh` (`checkin`). Un 2e moniteur
  `kairo-scan` existe, désactivé (à supprimer à la main, l'API ne le permet pas sans jeton).
- **Disponibilité** : le moniteur uptime gratuit est pris par Cortex → c'est la sentinelle qui sonde.

### Filtrage des données personnelles

Rien de personnel ne part, quel que soit le composant (testé : `app/src/lib/error-tracking.ts`,
`mcp/src/observability/error-tracking.test.mts`, `scraper/tests/test_ops_sentry.py`, ces deux
derniers de bout en bout par le vrai SDK) :

- ni requête, ni en-têtes, ni cookies, ni corps, ni IP, ni compte (sauf l'identifiant dans l'app) ;
- ni variables locales, ni lignes de code source autour d'une erreur (un CV, une note y passent) ;
- d'un fil d'Ariane, seulement catégorie, niveau, heure ;
- adresses e-mail, jetons (JWT, clés `sk-`, `whsec_`, `Bearer …`) et paramètres d'URL effacés de
  tout texte (message, exception, étiquettes) ;
- Python : aucune intégration activée d'office (celle d'Anthropic décrirait les prompts).

Sentry est un sous-traitant : il figure à la page Confidentialité.

## Webhook Railway

Projet `kairo`, événements `Deployment.crashed`, `Deployment.failed`, `Deployment.oom_killed`,
vers `https://app.kairocareer.app/api/ops/railway?token=<KAIRO_OPS_WEBHOOK_SECRET>`. Le secret
est une variable Vercel de l'app et vit dans Bitwarden (`kairo`). Sans le bon secret : 401. La
route ne garde que type, service et environnement (étiquettes bornées), puis une issue Sentry par
service et par type.

## Sentinelle, étape `services`

À chaque passage (`sentinelle/src/steps/services.ts`), sans navigateur ni base :

1. `app.kairocareer.app/api/health` et `mcp.kairocareer.app/healthz` répondent 200 ;
2. si `RAILWAY_API_TOKEN` (jeton de **projet** Railway, environnement production) est posé sur
   `kairo-sentinelle` : chaque cron de `SENTINELLE_CRONS` a un horaire, chacun a tourné à son
   dernier créneau (marge 90 min), aucun service continu n'est resté planté. Sans jeton : `warn`.

Une étape rouge deux passages de suite = e-mail « Panne », puis « Rétabli » (docs/SENTINELLE.md).

## Tester chaque canal

| Canal | Comment déclencher | Où vérifier |
|---|---|---|
| Webhook Railway | outil `test-webhook` du MCP Railway sur le webhook du projet (`Deployment.crashed`) | issue « Railway : … a planté » dans `kairo-app`, puis e-mail |
| App | `curl -X POST https://app.kairocareer.app/api/client-error -H 'origin: https://app.kairocareer.app' -d '{"name":"Test","message":"alerte de test","path":"/"}'` | issue `Test: alerte de test` |
| MCP | `railway ssh --service kairo-mcp` puis `node -e` qui écrit une ligne `error` (ou redémarrage avec un `SENTRY_DSN` de test) | issue dans `kairo-mcp` |
| Workers | `bwsr all -- env SENTRY_DSN=<dsn kairo-workers> uv run python -c "import ops_sentry as o; o.init('test'); o.alert('alerte de test', fingerprint=['test']); o.flush()"` (dans `scraper/`) | issue dans `kairo-workers` |
| Moniteur de sauvegarde | la nuit suivante, ou un battement `?status=error` (voir `checkin` de `nightly.sh`) | Sentry › Crons › `kairo-backup` |
| Sentinelle | `SENTINELLE_ONLY=services npm run run:local` (dans `sentinelle/`) | ligne `services` du journal |

Après un test, résoudre l'issue dans Sentry (sinon la vraie panne suivante du même type ne
renvoie pas d'e-mail : elle s'ajoute à l'issue ouverte).

## Journaux structurés

`app/src/lib/log.ts` : une ligne JSON par événement (`ts`, `level`, `event`, champs scalaires). Dans Vercel → Logs, filtrer par texte sur le nom de l'événement.

| Événement | Sens |
|---|---|
| `request.error` | erreur non rattrapée d'une page ou d'une route (chemin, route, résumé) |
| `client.error` | erreur d'écran relayée par le navigateur |
| `ops.railway` | événement du webhook Railway (type, service, environnement) |
| `rate_limit.blocked` | un compte a dépassé un plafond (`scope`) |
| `rate_limit.unavailable` | le compteur n'a pas répondu, la requête est passée |
| `capture.read` | Gemini a lu une note (`model`, `ms`) |
| `capture.gemini.skip` | un modèle de la chaîne n'a pas répondu (`model`, `why` : http / timeout / network / no_json, `status`, `code` du fournisseur) ; `removed: true` = Google refuse ce modèle, son nom est à corriger dans `LLM_MODEL_STABLE` |
| `capture.gemini.key_refused` | clé Gemini refusée (401, 403) |
| `capture.gemini.failed` | toute la chaîne a échoué : la note part en file |
| `capture.queued` · `capture.queue.failed` | note mise en file, ou refusée par la base (cadence, migration 115 absente) |
| `capture.job.unreadable` · `capture.job.not_closed` · `capture.network.unavailable` | lecture ou fermeture d'un job impossible, contacts du compte illisibles |

Règle pour tout nouveau journal : passer par `logEvent`, jamais d'e-mail, jamais de contenu de dossier, de profil ou de note.

## Ce qui n'est pas couvert

- **Supabase coupé** (402, quota) : vu indirectement (crons rouges, sentinelle), pas en tant que
  tel. Le garde-fou de quota (`quota_guard.py`) prévient avant.
- **Source maps de l'app** : piles d'appels minifiées tant que `SENTRY_AUTH_TOKEN` manque.
- **GitHub Actions** : presque tout est désactivé ; les runs restants (CI · MCP, CI · Sentinelle)
  écrivent eux-mêmes à Ben en cas d'échec.
