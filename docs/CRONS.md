# Tâches planifiées (Railway) et CI

À partir de la PR infra-cron (20/10/2026), les tâches planifiées de la prod ne tournent plus sur
GitHub Actions : le quota gratuit de minutes d'un dépôt privé était épuisé le 19/10 (la CI en avait mangé l'essentiel)
et Ben ne veut pas de plafond de dépense GitHub. Elles tournent dans le projet Railway `kairo`
(`048a0378-e586-4674-bb07-f25b156f9c88`, le seul), en **services cron**, à côté des workers.
Les workflows GitHub restent, en lancement manuel seulement (secours). Les services sont créés par
Cowork après la fusion (§ Procédure) ; état réel : `railway cron list --service <nom>`.

## Les services (cinq tâches + la sentinelle)

| Service | Ce qu'il fait | Racine | Dockerfile | Cron (UTC) | Délai propre |
|---|---|---|---|---|---|
| `kairo-scan` | scan quotidien : `cron.py daily` (registre, sources, règles, ingestion, offres mortes, enfilement, classement ; le résumé du jour part ensuite, `kairo-digest`) | `/scraper` | `Dockerfile.cron` | `0 6 * * *` | 120 min |
| `kairo-season` | passe saison : `cron.py season` (pages `season: true`, `docs/SOURCES.md` § 13) | `/scraper` | `Dockerfile.cron` | `23 8,11,14,17,20 * * *` | 20 min |
| `kairo-digest` | résumé du jour : `cron.py digest` (`alerts.py` : un e-mail par compte qui l'a demandé, propriétaire compris ; `docs/EMAIL.md`) — variable du service `KAIRO_CRON_PASS=digest` ; reclasse d'abord tous les comptes, sans IA ; finit par le relevé du quota Supabase (`quota_guard.py`, `docs/egress.md` § Garde-fou) puis l'instantané de l'administration (`admin_daily.py` → `admin_daily_snapshot()`, migration 245, toléré) | `/scraper` | `Dockerfile.cron` | `15 8 * * *` | 20 min |
| `kairo-backup` | sauvegarde : `scripts/backup/nightly.sh` (complète, légère ou incrémentale, restauration d’essai, chiffrement, bucket, purge 21 j) | `/scripts/backup` | `Dockerfile` | `40 2 * * *` | par commande réseau (≈ 25 min au plus) |
| `kairo-models-watch` | veille des modèles **sans jeton GitHub** : `scraper/models_watch_cron.py` (check seul, e-mail si un modèle est à évaluer ou à tarifer ; l'issue / la PR : `gh workflow run models-watch.yml`), `docs/MODELS.md` | `/scraper` | `Dockerfile.cron` + start command `/app/.venv/bin/python models_watch_cron.py` | `23 5 * * 1` | — |
| `kairo-sentinelle` | parcours synthétiques en prod (landing, connexion, Google, paywall + Checkout LIVE sans payer, écrans d'un abonné), alerte au 2e échec de suite : `docs/SENTINELLE.md` | `/sentinelle` | `Dockerfile` | `17 * * * *` | 12 min (`SENTINELLE_DEADLINE_MIN`) |

Mêmes horaires que les anciens workflows. Une différence : Railway lance à l'heure (à quelques
minutes près), là où GitHub lançait le scan « 06:00 » six à huit heures plus tard.

Réglages communs aux cinq (dashboard ou `update-service` du MCP Railway) :

- **Restart policy : `NEVER`.** Indispensable : la politique par défaut (« On Failure », 10 essais)
  relancerait un scan en échec jusqu'à dix fois (dix fois le débit vers les sites, dix e-mails).
- Source : dépôt `Benabens/kairo`, branche `main`. Watch patterns : `scraper/**` pour
  `kairo-scan`, `kairo-season` et `kairo-digest`, `scripts/backup/**` pour `kairo-backup`, `scraper/models_watch*.py` et
  `scraper/scoring/models.py` pour `kairo-models-watch`.
- Région : `europe-west4` comme les workers. Pas de domaine, pas de healthcheck, pas de volume.

### Pourquoi un délai dans le code

Railway ne coupe **jamais** un cron qui traîne : il saute les lancements suivants tant que le
précédent est « Active ». Un scan bloqué arrêterait donc tous les scans suivants, sans bruit.
`cron.py` donne à chaque étape son propre délai (le scan des sources : 85 min ; 25 à 70 min
mesurées en octobre) et à la passe un délai global ; passé ce délai, plus rien ne démarre et la
passe sort en échec. `nightly.sh` met un délai sur chaque commande qui passe par le réseau.

Ce délai sépare aussi les passes entre elles, sans verrou partagé : le scan (06:00 + 120 min =
08:00 au plus tard) finit 15 min avant le résumé du jour (08:15) et 23 min avant la première
passe saison (08:23), une passe saison (20 min) finit bien avant la suivante. Le résumé du jour
ne lit aucun site : il peut chevaucher le début d'une passe saison (il reclasse tous les comptes,
elle reclasse le compte du scan à sa fin : deux classements sans IA, qui écrivent les mêmes verdicts) ; `test_cron.py` vérifie sur le tableau ci-dessus qu'il reste au moins
15 min entre deux passes (Railway lance « à quelques minutes près »). Les lancements à la main
(Railway, workflows de secours, bouton de l'app) n'ont pas cette garde : regarder d'abord
`railway cron list`. Deux passes à la fois doubleraient le débit vers un site. L'ancien
workflow s'en gardait en lisant l'état des runs GitHub ; il n'y a plus rien à lire.

### Ce que `cron.py` reprend des workflows (tests : `scraper/tests/test_cron.py`)

- Une étape en échec fait sauter les suivantes, **sauf le classement** (`rerank.py`), qui tourne
  toujours : un scan partiel reste à classer, un profil modifié depuis la veille est rattrapé.
- Le résumé du jour est **sa propre passe** (`digest`, 08:15 UTC, un e-mail par jour à heure fixe
  pour tous les comptes, propriétaire compris — e-mails v2, 24/11/2026) : ni le scan ni les passes
  saison n'écrivent plus. Même règle que l'alerte d'avant : il reclasse d'abord tous les comptes
  (`rerank.py --all`, sans IA) et **n'envoie que si ce classement réussit** ; sinon la passe
  rougit et les offres du jour partent le lendemain, encore récentes (48 h). Il n'annonce que des
  offres dont la note est corrigée (`rank_version`).
- Étapes tolérées (leur échec ne rougit rien) : le registre, les offres mortes, l'enfilement du
  propriétaire. Les offres mortes sont deux étapes : la tête des comptes est interrogée même si
  la lecture des boards a échoué (dans le workflow, l'échec de la première sautait la seconde).
- Passe saison sans annonce nouvelle (`new=0`) : ni notation ni ingestion ; classement seul.
- Passe rouge → **un e-mail** (Resend, à `KAIRO_ALERT_TO`, expéditeur `KAIRO_OPS_FROM`, gabarit commun
  des e-mails techniques : une ligne par étape, bouton vers les journaux Railway) qui nomme les étapes en échec, y compris
  une passe arrêtée de l'extérieur (SIGTERM d'un redéploiement : « interrompue »). GitHub écrivait à
  Ben quand un run planifié rougissait ; Railway ne le fait pas.

## Le bucket des sauvegardes

Bucket Railway **`kairo-backups`**, région `ams` (Amsterdam, la plus proche des services en
`europe-west4`). Privé (pas de bucket public chez Railway), chiffré au repos, sans lien public.

Pourquoi un bucket Railway plutôt qu'un bucket privé Supabase Storage :

1. **Une sauvegarde doit survivre à ce qu'elle sauvegarde.** Projet Supabase supprimé, compromis
   ou mis en pause (offre gratuite) : un bucket du même projet part avec. Le bucket Railway est
   chez un autre fournisseur.
2. Aucune clé de plus dans le service : écrire dans Supabase Storage demanderait la service-role
   au service de sauvegarde. Le bucket Railway donne ses identifiants par références de variables,
   que personne ne recopie.
3. Les 1 Go de Storage de l'offre gratuite Supabase servent aux documents des comptes
   (`apply-documents`, `interview-files`) ; 14 archives n'ont pas à les entamer.
4. Coût : 0,015 $ par Go et par mois, opérations et sortie gratuites. 14 archives d'environ 15 Mo :
   moins d'un centime par mois.

Ni versioning ni règle de cycle de vie chez Railway : la purge est faite par `nightly.sh`, **après
un dépôt réussi seulement** (`rclone delete --min-age 14d`). Des nuits en échec n'effacent donc
jamais les archives d'avant. Le service ne détient que la clé PUBLIQUE age : rien sur Railway ne
déchiffre une archive.

## Variables

Jamais une valeur secrète dans un fichier du dépôt ni dans un message. Les références
`${{service.VARIABLE}}` se résolvent chez Railway : la valeur n'est recopiée nulle part.

### `kairo-scan`, `kairo-season` et `kairo-digest`

| Variable | Valeur | Où la trouver |
|---|---|---|
| `RAILWAY_DOCKERFILE_PATH` | `Dockerfile.cron` | — |
| `KAIRO_CRON_PASS` | `daily` (kairo-scan) · `season` (kairo-season) · `digest` (kairo-digest) | — |
| `SUPABASE_URL` | `${{kairo-llm-worker.SUPABASE_URL}}` | référence |
| `SUPABASE_SERVICE_ROLE_KEY` | `${{kairo-llm-worker.SUPABASE_SERVICE_ROLE_KEY}}` | référence |
| `RESEND_API_KEY` | clé Resend (secret) | vault « Comptes & accès (sensible) », section « Kairo — clé Resend » (posée par `scripts/setup-resend-key.sh`) |
| `KAIRO_ALERT_TO` | l'adresse d'alerte de Ben | la même que le secret GitHub `KAIRO_ALERT_TO` (illisible chez GitHub : Ben la donne) |
| `KAIRO_ALERT_FROM` | `Kairo <kairo@kairocareer.app>` (offres, Gmail ; était `alertes@` avant le 24/11/2026) | — |
| `KAIRO_OPS_FROM` | `Kairo (ops) <ops@kairocareer.app>` (e-mails techniques au propriétaire) | — |
| `KAIRO_UNSUB_SECRET` | secret du lien « Ne plus recevoir » (kairo-digest seulement) | Bitwarden, projet `kairo` ; **la même valeur** que la variable Vercel du projet `app` (elle vérifie les liens) |
| `SUPABASE_ACCESS_TOKEN` | jeton d'accès personnel Supabase (kairo-digest seulement : relevé du quota, estimé par les journaux de l'API v1) | Bitwarden, projet `kairo` ; posé sur `kairo-digest` le 01/12/2026 ; sans lui, le relevé se dit désactivé et la passe reste verte (`docs/egress.md` § Garde-fou) |
| `KAIRO_APP_URL` | `https://app.kairocareer.app` | variable GitHub du même nom |
| `KAIRO_RECONCILE_APPLY` | `1` (kairo-scan seulement) | variable GitHub du même nom |
| `ALLOWED_EMAIL` | `${{kairo-llm-worker.ALLOWED_EMAIL}}` — optionnelle, **décision de Ben** | absente sur GitHub : l'enfilement du propriétaire se sautait (comportement d'aujourd'hui, gardé si elle n'est pas posée). Posée, la file du Mac reçoit le rattrapage dès la fin du scan au lieu d'attendre le lendemain matin. |

Mémoire du scan (`kairo-scan` et `kairo-season` ; `docs/egress.md` § Mémoire du scan) : bucket
Railway **dédié** `kairo-scan-memory` (pas `kairo-backups` : le scraper ne doit pas pouvoir effacer
les sauvegardes), à créer avec la migration 235 (13/12). Sans ces variables, pas de mémoire : tout
est relu comme avant.

| Variable | Valeur |
|---|---|
| `KAIRO_MEMORY_S3_ENDPOINT` | `${{kairo-scan-memory.ENDPOINT}}` |
| `KAIRO_MEMORY_S3_BUCKET` | `${{kairo-scan-memory.BUCKET}}` |
| `KAIRO_MEMORY_S3_ACCESS_KEY_ID` | `${{kairo-scan-memory.ACCESS_KEY_ID}}` |
| `KAIRO_MEMORY_S3_SECRET_ACCESS_KEY` | `${{kairo-scan-memory.SECRET_ACCESS_KEY}}` |
| `KAIRO_MEMORY_S3_REGION` | `${{kairo-scan-memory.REGION}}` |

Optionnelles, absentes sur GitHub aussi (défauts du code) : `JSEARCH_API_KEY`,
`KAIRO_ALERT_MAX_MAILS`, `KAIRO_MAX_NEW_SCORES`, `KAIRO_MAX_RESCORE_STALE`,
`KAIRO_AGGREGATOR_MAX_AGE_DAYS`.

### `kairo-backup`

| Variable | Valeur | Où la trouver |
|---|---|---|
| `SUPABASE_DB_URL` | URL du pooler en mode SESSION, mot de passe inclus (secret) | **Ben seul** : Supabase → Connect → *Session pooler* (port 5432), forme `postgresql://postgres.ealoldcwufvzytyhonpi:<mot de passe>@aws-0-eu-west-1.pooler.supabase.com:5432/postgres`. Le secret GitHub du même nom ne se relit pas. Railway n'a pas d'IPv6 sortant : la connexion directe ne répond pas, le pooler si. |
| `BACKUP_AGE_RECIPIENT` | clé publique `age1…` | `gh variable get BACKUP_AGE_RECIPIENT` (publique) |
| `BACKUP_S3_ENDPOINT` | `${{kairo-backups.ENDPOINT}}` | référence au bucket |
| `BACKUP_S3_BUCKET` | `${{kairo-backups.BUCKET}}` | référence au bucket |
| `BACKUP_S3_ACCESS_KEY_ID` | `${{kairo-backups.ACCESS_KEY_ID}}` | référence au bucket |
| `BACKUP_S3_SECRET_ACCESS_KEY` | `${{kairo-backups.SECRET_ACCESS_KEY}}` | référence au bucket |
| `BACKUP_S3_REGION` | `${{kairo-backups.REGION}}` | référence au bucket |
| `RESEND_API_KEY`, `KAIRO_ALERT_TO`, `KAIRO_OPS_FROM` | comme ci-dessus | alerte d'échec (`scripts/backup/alert.json`, gabarit commun) |

Si l'onglet *Credentials* du bucket indique le style d'URL « path » (anciens buckets) :
`BACKUP_S3_PATH_STYLE=true`. Un bucket créé aujourd'hui est en « virtual-hosted » (défaut).

### `kairo-models-watch`

Depuis le 15/11/2026 le service tourne **sans GH_TOKEN** (il plantait chaque lundi depuis le
26/10 faute de jeton) : racine `/scraper`, `RAILWAY_DOCKERFILE_PATH=Dockerfile.cron` (l'image du
scan), start command `/app/.venv/bin/python models_watch_cron.py`. Il ne fait que le `check` sur
le code de l'image et prévient Ben par e-mail s'il y a un modèle à tarifer ou à évaluer ; l'issue
ou la PR se crée alors avec `gh workflow run models-watch.yml` (minutes GitHub dépensées
seulement ce jour-là). Rien de neuf : sortie 0. Échec (clé 401…) : e-mail d'alerte, sortie 1.

| Variable | Valeur | Où la trouver |
|---|---|---|
| `RAILWAY_DOCKERFILE_PATH` | `Dockerfile.cron` | — |
| `ANTHROPIC_API_KEY` | `${{kairo-llm-worker.ANTHROPIC_API_KEY}}` | référence |
| `RESEND_API_KEY`, `KAIRO_ALERT_TO`, `KAIRO_OPS_FROM` | comme ci-dessus | l'e-mail de la veille et l'alerte d'échec |

Mode complet (issue / PR ouvertes par Railway, `scripts/cron/models-watch-railway.sh`) : demande
un `GH_TOKEN` à grain fin créé par **Ben seul** (github.com → Settings → Developer settings →
Fine-grained tokens → dépôt `Benabens/kairo` seul, *Contents*, *Issues*, *Pull requests* en
lecture-écriture, expiration 1 an) ; repasser alors le service en racine `/scripts/cron`,
`RAILWAY_DOCKERFILE_PATH=Dockerfile.models-watch`, sans start command.

## Procédure (Cowork, MCP Railway), après la fusion de la PR

Les services construisent `main` : `scraper/cron.py`, les Dockerfiles et les scripts doivent y être.

1. **Bucket** : `create-bucket` projet `kairo`, nom `kairo-backups`, région `ams`.
2. **Services** : pour chacun des quatre, créer le service depuis le dépôt `Benabens/kairo`
   (branche `main`), puis `update-service` : `rootDirectory`, `dockerfilePath`, `cronSchedule`,
   `restartPolicyType: NEVER`, `watchPatterns`, région `europe-west4` (tableau du haut).
3. **Variables** : `set-variables` avec `skipDeploys: true`, service par service (tableaux
   ci-dessus). Les deux secrets que seul Ben a : `SUPABASE_DB_URL`, `GH_TOKEN` ; Ben les colle
   lui-même dans le dashboard ou par `railway variable set <NOM> --stdin --service <service>`.
4. **Déployer**, puis lancer chaque service une fois hors horaire et lire le résultat :
   ```bash
   railway cron run  --service kairo-backup --yes        # ~2 min ; le bucket reçoit une archive
   railway cron list --service kairo-backup              # EXITED attendu ; CRASHED = lire les logs
   railway cron run  --service kairo-season --yes        # ~2 min
   railway cron run  --service kairo-scan --yes          # 30 à 80 min ; pas pendant une passe saison
   railway cron run  --service kairo-models-watch --yes  # « Rien à proposer. » ou un e-mail
   ```
   La dernière ligne de `railway cron list` donne la commande `railway logs` du dernier run.
5. **Vérifier** : l'archive dans le bucket (dashboard → `kairo-backups` → *Files*) ; pour le scan,
   la ligne du jour dans `scrape_run` et la dernière ligne du journal (`✓ le scan quotidien : vert`).

### Ajout du résumé du jour (`kairo-digest`, e-mails v2 du 24/11/2026)

Même recette que les quatre premiers, après la fusion : créer le service depuis `main`, racine
`/scraper`, `RAILWAY_DOCKERFILE_PATH=Dockerfile.cron`, `cronSchedule` `15 8 * * *`,
`restartPolicyType: NEVER`, watch patterns `scraper/**`, région `europe-west4` ; variables de
`kairo-scan` (tableau du haut) avec `KAIRO_CRON_PASS=digest`, sans `KAIRO_RECONCILE_APPLY` ni
`ALLOWED_EMAIL`, plus `KAIRO_UNSUB_SECRET`. Essai : `railway cron run --service kairo-digest --yes`
(≈ 1 min ; « ✓ le résumé du jour : vert »). Tant qu'il n'existe pas, plus aucun résumé ne part :
le scan et les passes saison n'en envoient plus.

## Surveillance

- Passe rouge : e-mail « Échec : le scan quotidien » (une ligne par étape, bouton vers les
  journaux), expéditeur « Kairo (ops) ». Sauvegarde rouge : « Échec : sauvegarde de la nuit ».
  Veille rouge : « Échec : veille des modèles ». Un cron qui ne démarre pas du tout (build cassé,
  horaire perdu — kairo-models-watch, du 09/11 au 05/12) : sentinelle, étape `services` (créneau
  sauté, horaire absent), webhook Railway → Sentry (build raté, plantage) et, pour la sauvegarde,
  le moniteur Sentry `kairo-backup`. Détail : docs/OBSERVABILITY.md.
- Exceptions des étapes : Sentry `kairo-workers` (chaque étape passe par `ops_sentry.py`).
  `SENTRY_DSN` est posé sur chaque service cron.
- `railway cron list --service <service>` : `SKIPPED` = le run d'avant tournait encore (il ne
  devrait plus arriver : délais du code) ; `CRASHED` = sortie non nulle.
- Coût attendu : quelques dizaines de minutes de calcul par jour, de l'ordre de 1 à 2 $ par mois
  pour les cinq (à relire sur la facture Railway du premier mois).

## Secours manuel (GitHub Actions)

Quand Railway ne peut pas (et s'il reste des minutes GitHub) : `gh workflow run scrape.yml`,
`season.yml`, `backup.yml` (archive en artefact du run, pas dans le bucket), `models-watch.yml`.
Les workflows du scan, de la passe saison et de la veille jouent les mêmes scripts que Railway ;
`backup.yml` garde sa propre chaîne (mêmes `dump.sh` et `verify.sh`, archive en artefact). Avant
d'en lancer un, vérifier qu'aucun run Railway ne tourne (`railway cron list`). Le bouton
« Scanner maintenant » de l'app (propriétaire seul) lance encore `scrape.yml` : à rebrancher sur
`railway cron run` (jeton Railway côté Vercel), ticket à part.

Depuis le Mac, sans GitHub ni Railway : `cd scraper && uv run python cron.py daily --trigger manual`
(les scripts lisent `scraper/.env`) ; passe saison : `cron.py season --trigger manual`.

## CI

Trois workflows, filtrés par chemins : `ci-app.yml` (app), `ci-scraper.yml` (scraper + SQL),
`ci-rest.yml` (bout en bout, deux comptes à travers PostgREST, non bloquant). Règles :

- Un workflow ne part que si la PR touche ses chemins ; la doc (`docs/**`, tout `*.md`) ne lance
  rien. Les chemins comprennent les fichiers que les tests lisent de l'autre côté (vecteurs communs
  app ↔ scraper, stubs SQL, migrations pour les tests SQL de l'app).
- Pas sur une PR en brouillon : le passage en « prête » la lance.
- **Plus de run sur un push de `main`** : la PR a déjà testé le résultat de sa fusion avec main
  (`refs/pull/N/merge`) ; ce second run doublait le coût de chaque fusion. Lancement à la main
  possible : `gh workflow run ci-app.yml --ref <branche>`.
- `concurrency` par workflow et par branche, `cancel-in-progress` : un nouveau push annule le run
  en cours de la même PR.

Mesure sur les 252 runs d'octobre (au 20/10), minutes facturées (arrondies à la minute par job) :

| | Minutes |
|---|---|
| Avant | 1 561 |
| Filtres + brouillons, push de main gardé | 546 (÷ 2,9) |
| Filtres + brouillons, sans push de main (retenu, à confirmer par Ben) | 237 (÷ 6,6) |

Mesure du 11/12 (PR ci-minutes-flaky ; l'API `timing` renvoie désormais `billable: 0`, les minutes
sont recalculées job par job, arrondies à la minute) : **142 min sur les 30 derniers jours** (CI ·
MCP 117, Sentinelle 18, E2E 4, Extension 3), soit 7 % des 2 000 min gratuites. CI · App, Scraper et
Bout en bout sont désactivées à la main ; à l'activité de ces 30 jours (101 PR, ~1,65 run exécuté
par PR), les rallumer coûterait ~400 + ~140 + ~200 min, total ~880 min/mois.

- Sur les 262 jobs rouges des 60 derniers jours, 241 n'ont jamais démarré (« recent account
  payments have failed », 19-29/10). Les 21 autres : causes et corrections dans la description de la PR ci-minutes-flaky.
- `timeout-minutes` = plus du double du plus long run mesuré (commentaire dans chaque workflow).
- Toute copie de l'app dans le MCP (`mcp/scripts/sync-*.mts`) doit être dans les `paths` de
  `ci-mcp.yml` : `mcp/src/kairo/ci-paths.test.mts` le vérifie pour tous les scripts à la fois.

Rejouer la CI en local quand GitHub ne démarre pas : les étapes de chaque workflow, telles quelles
(Postgres local : `scraper/tests/pg/embedded.sh up`, `KAIRO_TEST_DB_URL=postgresql://postgres@127.0.0.1:54329/postgres`).
