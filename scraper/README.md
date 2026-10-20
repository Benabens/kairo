# Kairo — scraper (Étapes 1 & 2 : scraping → CSV → scoring)

- **Étape 1** — `run.py` : collecte jobs & stages depuis les boards officiels
  **Greenhouse, Lever, Ashby et SmartRecruiters**, puis Indeed & LinkedIn via
  [python-jobspy](https://github.com/speedyapply/JobSpy), dédoublonne et écrit un
  **CSV brut** dans `output/opportunities_*.csv`.
- **Étape 2** — `score.py` : applique un **pré-filtre à règles** (gratuit) puis
  un **scoring LLM** (Claude Haiku) sur ce CSV, et écrit `output/scored_*.csv`
  trié par pertinence (score 0-100 + raison + `kind` corrigé).

`score.py` peut lire Supabase pour réutiliser une note compatible, mais n'écrit
jamais dans la base et n'envoie aucune alerte. Les écritures restent isolées
dans `ingest.py`.

## Installer

Prérequis : [uv](https://docs.astral.sh/uv/). uv télécharge Python 3.12 au besoin.

```bash
cd scraper
uv sync            # crée .venv/ et installe les dépendances (+ télécharge Python 3.12)
```

## Lancer

```bash
cd scraper
uv run python run.py
```

Le run :

1. lit `config.yaml` (mots-clés, localisations, sites, types) ;
2. interroge chaque source (tolérant à l'échec : une source rate-limited
   n'interrompt pas le run) ;
3. dédoublonne par **URL** et par **hash (titre + société + lieu)** ;
4. lit la **date limite de candidature** dans la description quand l'annonce
   l'écrit en clair (`deadlines.py` — formule explicite + date avec année,
   jamais devinée, jamais sur un événement) ;
5. écrit `output/opportunities_YYYYMMDD_HHMM.csv` ;
6. imprime un compte-rendu : nb par source, par type, après dédoublonnage,
   deadlines extraites, incidents.

Rattrapage des offres déjà en base : `uv run python backfill_deadlines.py`
(dry-run avec extraits ; `--apply` pour écrire — seules les lignes sans
deadline sont touchées). Ce que les règles ratent, un LLM local et gratuit le
relit : `uv run python deadlines_llm.py --limit 200` (voir « Relecture LLM des
deadlines » plus bas).

## Configurer le scraping

Tout se règle dans [`config.yaml`](config.yaml) :

- les entreprises suivies directement vivent dans [`registry.yaml`](registry.yaml)
  (registre entreprise → plateforme, voir `docs/SOURCES.md`) ; `ats.include_title_terms`
  filtre avant le LLM pour contrôler le volume ;
- `sites` : sous-ensemble de `[indeed, linkedin]`. **Indeed** est le plus fiable ;
  **LinkedIn** rate-limite souvent (un compteur à 0 dans le rapport = source
  bloquée). Glassdoor/Google ont été retirés (0 résultat à l'étape 1).
- `queries` : mots-clés + `kind` (`internship` / `job`) + `job_type` JobSpy.
- `locations` : `location` + `country_indeed`. « Remote » est **contraint par
  pays cible** — sinon LinkedIn ramène un « Remote » mondial.
- `results_wanted`, `hours_old`, `delay_seconds`.
- `jobspy_max_workers` : parallélisme borné (défaut projet : 3, maximum code :
  4) pour que les 300 couples mondiaux restent déployables sans créer une
  rafale incontrôlée contre Indeed/LinkedIn.
- `jsearch` : pilote RapidAPI optionnel. Il sélectionne quatre termes par défaut
  par run et fait tourner le marché cible du lundi au dimanche. Sans
  `JSEARCH_API_KEY`, la source est silencieusement inactive. Monter à six
  uniquement après vérification du quota et des frais de dépassement du plan.

Après sept runs avec JSearch :

```bash
uv run python jsearch_report.py
```

Le rapport compare le lift unique après dédoublonnage et la proportion d'offres
datant de trois jours ou moins. Seuils actuels : 10 % de lift ou +15 points de
fraîcheur pour recommander de conserver la source.

## Scoring (Étape 2)

```bash
cd scraper
uv run python score.py                    # dernier output/opportunities_*.csv, backend auto
uv run python score.py output/xxx.csv     # fichier précis
uv run python score.py --backend mock     # force l'heuristique locale (aucun réseau)
uv run python score.py --rescore-all      # ignore la mémoire DB et renote tout
uv run python score.py --max-new-scores 500  # quota, surplus ingéré sans score
```

Le run : **règles** (écarte le bruit géo + métiers hors-sujet, marque
« suspects » les incohérences) → **LLM** (lots de ~20, JSON strict) →
`output/scored_YYYYMMDD_HHMM.csv` (colonnes Étape 1 + `score`, `reason`,
`score_version`, `kind_corrigé`, `rule_action`, `rule_flags`), trié par score décroissant.
Le profil de scoring vit dans [`profile.yaml`](profile.yaml).

Quand Supabase est disponible, `score.py` retrouve les offres déjà notées par
leur empreinte puis par leur URL et **ne les renvoie pas au LLM**. Le CSV garde
leur score existant ; seules les nouveautés coûtent des tokens. `--rescore-all`
est réservé à un changement volontaire de modèle, de prompt ou de profil.
Le profil distingue aussi les `priority_companies` : elles donnent un bonus à
un rôle technique adjacent, sans pouvoir sauver un métier hors-sujet ou senior.
Les titres explicitement Senior/Staff/Lead/Manager sont toujours collectés et
ingérés pour ne rien perdre, mais les règles les écartent gratuitement du LLM
sauf si le titre contient aussi un signal early-career.
En production, le workflow borne par défaut le scoring des nouveautés à 500
offres par run (`KAIRO_MAX_NEW_SCORES`). Le surplus n'est jamais supprimé : il
est ingéré avec `score = NULL`, puis repris par `rescore.py` aux runs suivants.

### Rattrapage du backlog (`rescore.py`)

```bash
uv run python rescore.py --dry-run          # plan : combien sans score / à ancienne stratégie
uv run python rescore.py --limit 300        # note 300 offres sans score (+100 « stale »), lots de 20
uv run python rescore.py --limit 0 --workers 3   # tout le backlog, 3 lots en parallèle
```

Ordre de grandeur mesuré (Haiku via la CLI, sans réflexion étendue) : ~13 s par
lot de 20, soit ~250 offres/min avec 3 workers.
Les plus récentes d'abord ; chaque ligne est écrite dès que son lot répond, donc
**Ctrl-C puis relance reprend** sans rien renoter. Un lot en échec (CLI ou API
indisponible, réponse illisible) ne produit aucun score ; après `--max-failures`
(3) échecs d'affilée le run s'arrête. Sans backend réel → code de sortie 2,
aucune écriture. Fin de run : meilleures notes du lot + nombre d'offres restant
sans score.

**Re-scoring COMPLET après un changement de profil (`rescore_all.sh`).** Le
`headline` (et `global_context`, `keywords`…) entre dans `score_version` : le
changer rend TOUTES les notes « stale ». La table `profile` de Supabase (éditée
dans les Réglages de l'app) **fait foi** sur `profile.yaml` : corriger le YAML
seul ne change rien à ce que le LLM lit — `uv run python
sync_profile_headline.py --apply` pousse le headline du YAML dans la table
(aperçu sans `--apply`). Puis `uv run python score_diff.py snapshot
/tmp/kairo-scores-before.json` (photo), `nohup ./rescore_all.sh > /dev/null
2>&1 &` (boucle `nohup` + `caffeinate`, `--confirm-mass-rescore`, journal
`/tmp/kairo-rescore-all.log`, pid `/tmp/kairo-rescore-all.pid`, reprise,
répit croissant sur échec — modèle de `deadlines_all.sh`), et à la fin
`uv run python score_diff.py compare /tmp/kairo-scores-before.json` : renotées,
mouvements ≥ 10 points, anciens 90+, moyenne par famille de titre (PhD /
new-grad / stage / senior), plus fortes hausses et baisses. Le headline décrit
ce que Ben CHERCHE et son niveau réel, jamais ses technos : le score note
l'intérêt de l'offre, pas son niveau.

**Écartées par les règles ⇒ score 0.** L'app appelle « écartée » une offre à
score 0 (masquée par « Pertinents », visible sous « Tous »). `db._merge` garde
le score **LLM** d'une offre déjà notée que les règles re-DROPpent ensuite
(ex. « Senior » ajouté aux termes de séniorité), mais plus un score de REPLI
heuristique (« [heuristique] », affiché provisoire) — c'est ce qui laissait 6
« Senior/Staff » écartées au milieu des pertinentes. Rattrapage :
`uv run python reset_dropped_scores.py --dry-run` liste les `rule_action = drop`
à score > 0, re-applique les règles (une offre qu'elles n'écarteraient plus est
laissée telle quelle), et sans `--dry-run` remet à 0 avec la raison
« [écarté par règles] … · ancien score N remis à 0 le <date> ». `rescore.py` et
`deadlines_llm.py` ignorent les écartées.

### Classement : faisabilité et doublons (`rerank.py`) — sans IA

La note de l'IA est une note d'INTÉRÊT (`base_score`). `score` = cette note corrigée par le
lieu / visa, le niveau et la langue d'après le profil du compte ; une annonce vue par deux
sources n'est montrée qu'une fois. Calcul, barème et exploitation : `docs/RANKING.md`.

```bash
uv run python rerank.py --all --dry-run --report 25  # ce qui changerait, tête du classement, rien d'écrit
uv run python rerank.py --all                        # tous les comptes ; relancer n'écrit rien de plus
```

Le premier recalcul se lance à la main. Ensuite il tourne après chaque ingestion (`cron.py daily`, service Railway `kairo-scan`)
et chaque nuit (`nightly_update.sh`), avec `--scheduled` : rien tant que ce premier recalcul
n'a pas eu lieu. Aucune note d'IA n'est refaite : `score_version` ne bouge pas.

### Relecture LLM des deadlines (`deadlines_llm.py`) — local, gratuit

```bash
uv run python deadlines_llm.py --dry-run             # plan : annonces jamais relues, aucun appel
uv run python deadlines_llm.py --limit 200           # relit 200 annonces (CLI Claude Code, non facturé)
uv run python deadlines_llm.py --limit 0 --workers 3 # tout le backlog, 3 lots en parallèle, reprise
nohup ./deadlines_all.sh > /dev/null 2>&1 &          # TOUT le backlog en fond, survit au terminal
tail -f /tmp/kairo-deadlines-all.log                 # suivre ; kill "$(cat /tmp/kairo-deadlines-all.pid)" pour arrêter
```

Le LLM relit les annonces qui ont une **description mais aucune deadline**
(hors événements, hors offres écartées par les règles ; les mieux notées
d'abord) pour attraper les tournures que `deadlines.py` rate : « Please
complete your application before October 9, 2026 », « The closing date for
applications is September 28 », « Applications will be accepted until
November 23, 2026 ». **Seul backend accepté : `claude-cli`** (abonnement, aucun
appel facturé) — un backend facturé est refusé. Il ne reçoit que des extraits
autour des signaux de date (année, nom de mois, date numérique) ; une annonce
sans aucun signal est marquée relue sans appel. Les annonces LinkedIn sans
description restent hors périmètre (pas de `linkedin_fetch_description`).

**Jamais de date inventée.** La validation (`validate()`, testée) exige une
citation retrouvée mot pour mot dans l'annonce, avec jour et mois écrits —
l'année seule peut venir de la date de publication (première occurrence à
venir) ; elle refuse « rolling / open until filled », « end of October », les
dates de début, de diplôme ou de publication, les écritures ambiguës
(« 8/12/2026 »), les dates incohérentes (avant la publication, > 2 ans) et
tout doute du LLM (`confidence != high`). Chaque annonce relue est marquée
(`deadline_llm_checked_at`, migration 011), trouvée ou non : relancer la même
commande **reprend** là où on s'est arrêté (Ctrl-C compris) ; un lot en échec
n'écrit rien et sera retenté ; après `--max-failures` échecs d'affilée le run
s'arrête. Deadlines écrites et propositions refusées sont journalisées avec
leur citation dans `output/deadlines_llm.jsonl`. Ordre de grandeur (Haiku via
la CLI) : ~8 s par lot de 8, ~100 annonces relues par le LLM / min avec 3
workers. Pour refaire relire des annonces (prompt amélioré), remettre
`deadline_llm_checked_at` à NULL sur les lignes voulues.

**Tout le backlog en fond : `deadlines_all.sh`.** Boucle zsh qui relance
`deadlines_llm.py` par passes de 300 (`LIMIT`, 3 workers) **jusqu'à
épuisement**, lancée avec `nohup` pour survivre à la fermeture du terminal (et
sous `caffeinate -i` : pas de veille d'inactivité — capot fermé = veille quand
même, la boucle reprend au réveil). Journal lisible dans
`/tmp/kairo-deadlines-all.log` (`LOG`) : lot en cours, puis par passe « N
relues, N deadlines gagnées, N refus · cumul · reste » ; pid dans
`/tmp/kairo-deadlines-all.pid` (verrou : un seul exemplaire à la fois). Une
passe en échec (CLI indisponible, limite de débit) est retentée après un répit
croissant (1 → 30 min), abandon après 8 échecs d'affilée ; toutes les
garanties de `deadlines_llm.py` s'appliquent (rien de plus n'est écrit).
Relancer le script reprend là où il s'est arrêté.

### Exigences, éligibilité et écarts de compétences — module À PART (`requirements.py`, `fit.py`, `me.yaml`)

```bash
uv run python requirements.py --dry-run             # plan : stages à deadline < 60 j jamais analysés
uv run python requirements.py                       # extraction (claude-cli, gratuit), 3 appels en parallèle, reprise
uv run python requirements.py --days 90 --kind all  # élargir le périmètre
uv run python requirements.py --top 50              # les 50 offres en tête du classement, toute échéance
uv run python requirements.py --refit               # me.yaml a changé : verdicts recalculés, sans LLM
uv run python requirements_report.py                # → docs/requirements-report.md (l'agrégat, le vrai livrable)
```

But : savoir **ce qu'on demandera à Ben**, pour choisir ses prochains projets et
construire son CV. Ce module écrit dans SES colonnes (`requirements`,
`requirements_checked_at`, `fit_verdict`, `fit_gaps`, `skill_gaps` — migration
012, additive) et **ne touche à rien d'autre** : jamais `score`, jamais un tri,
un filtre ou un écran existant. Le score continue de mesurer l'intérêt de
l'offre ; une offre qui demande du C++ que Ben n'a pas encore fait reste
excellente — c'est lui qui a un travail à faire, pas l'offre qui baisse.

- **`me.yaml`** : le profil RÉEL, tranché par Ben le 17/09 (plan d'études SC
  2026-27 + Moodle) : BA3 à l'automne 2026 en escalier (BA4 validé, BA5 au
  printemps 2027), BSc 2027-2028, master ~2029, inscription continue ;
  disponibilité : prêt à **libérer un semestre** pour un bon stage, seul un
  début **avant février 2027** est hors d'atteinte (`earliest_start`, assistanat
  signé jusqu'à fin janvier) ; `academics` = domaines couverts par le cursus
  (acquis / en cours automne 2026 / au programme BA5/BA6, avec le code du
  cours) ; `skills` = technos pratiquées et « pas encore » explicites ;
  projets, langues, documents — dont le **relevé de notes EPFL manquant**.
  Distinct de `profile.yaml` (mots-clés de scoring).
- **`requirements.py`** : extraction par LLM, **claude-cli uniquement** (backend
  facturé refusé), une annonce par appel, schéma fixe (niveau, inscription,
  durée, fenêtre de début, engagement, langages, domaines, outils, documents,
  langues parlées, `hard` = exigé / souhaité). **Rien d'inventé** (`validate()`,
  testé) : chaque exigence dure doit porter une citation retrouvée mot pour mot
  dans l'annonce, sinon elle est jetée ; champ absent → null ; une fenêtre de
  début dont les mois/années ne se lisent pas dans la citation → null ; une
  durée doit se lire dans sa citation (« 10 weeks » → 2,3 mois, pas 10).
  Reprise via `requirements_checked_at` ; journal `output/requirements.jsonl`.
  Périmètre par défaut : stages dont la deadline tombe dans les 60 jours.
- **`fit.py`** : déterministe, sans LLM, testé — deux sorties **qui ne se
  mélangent jamais**. *Éligibilité* (`fit_verdict` `bloquant` | `ok` +
  `fit_gaps`) : uniquement l'administratif et le calendaire — bloquant **de
  principe** (niveau de diplôme exigé au-dessus du sien, inscription
  impossible) ou **de préavis** (`preavis` : début que même un décalage de
  semestre ne rattrape pas, avant `earliest_start`). Un temps plein pendant un
  semestre n'est plus bloquant en soi ; plus d'un semestre = « à vérifier »
  (partiel) ; engagement non précisé → jamais bloquant.
  *Écarts de compétences* (`skill_gaps`) : un **domaine académique** couvert
  par le cursus est acquis / en cours / au programme (jamais requalifié en
  techno), une **techno** (SQL, C++, JavaScript, Go, AWS…) reste manquante tant
  qu'elle n'est pas codée ; langues, documents ; statut + citation — purement
  informatif.
- **`requirements_report.py`** : l'agrégat — pour chaque exigence, combien
  d'offres la demandent (dont exigée), ce que les projets couvrent déjà, ce qui
  manque, une citation d'exemple ; documents demandés ; annonces bloquantes et
  leurs raisons citées. Markdown régénérable, aucune écriture en base.

Cas de référence (testé) : l'annonce Sony « Computer Vision Research Intern »
→ `bloquant` pour UNE raison de principe (master requis) plus un préavis (6 mois
à temps plein dès octobre 2026, avant février 2027), C++ et Computer Vision en
`skill_gaps` manquants, Machine Learning acquis via CS-233, score 85 inchangé.
Sur les 148 stages du 17/09 : 59 bloquantes avec la première règle → **38**
avec la disponibilité réelle (dont 12 par préavis seul), 110 ok ; le top des
technos manquantes ne bouge pas (SQL 31, C++ 29, JavaScript 27, Go 22, AWS 14).
 (cf. [`.env.example`](.env.example))

Le code ne change **jamais** entre local et prod. Depuis le 26/09 le backend est **routé par
utilisateur** (`scoring/routing.py`, voir « Routage LLM par utilisateur » plus bas) : le
propriétaire → `claude-cli` (abonnement, jamais facturé), un externe → `sdk` (`ANTHROPIC_API_KEY`).
`--backend mock` reste possible pour les tests (aucun appel). Modèle réglable via
`KAIRO_LLM_MODEL` (défaut : `DEFAULT_MODEL` de `scoring/models.py`, aujourd'hui `claude-haiku-5-5` ;
un modèle absent de cette table est refusé pour tout appel payant).

**CLI isolée (26/09, `scoring/backends.py`)** : chaque `claude -p` tourne en session isolée —
`--system-prompt` et `-p` séparés, `--setting-sources project` dans un dossier vide dédié
(`~/.kairo/llm-cwd`, réglable par `KAIRO_LLM_CWD`), aucun serveur MCP, aucun outil, aucun hook, pas
de persistance de session, `--json-schema` pour une sortie contrainte. Mesuré : 41 939 tokens de
contexte et 7 processus annexes par appel → 1 220 tokens (1 894 avec schéma) et 0 processus.

**Budget de concurrence global (`scoring/limiter.py`)** : `KAIRO_LLM_MAX_CONCURRENCY` slots (défaut
2), 1 sur batterie, verrous `flock` dans `~/.kairo/locks/` partagés par tous les scripts ; les
`--workers` sont plafonnés par ce budget ; `nice 10` pour les workers CLI.

Si le backend routé est **indisponible** (CLI absente, limite d'usage), `routing.resolve_for_user`
lève `BackendUnavailable` : le job attend, rien n'est inventé. `score.py --on-llm-failure mock`
(local seulement) garde un score de repli heuristique préfixé `[heuristique]`, **plafonné à 79**
(`MOCK_CEILING`), affiché provisoire dans l'app et remplacé par `rescore.py` ; en CI,
`--on-llm-failure none` : aucun repli n'est jamais écrit.

**Éligibilité à trois niveaux (27/09)** : `fit_verdict` ∈ `ok` · `a_risque` (négociable, raison
citée, il postule quand même : « MSc or equivalent », qualifications « preferred », début un peu tôt, durée ou calendrier discutable, droit au travail / visa qui
ne bloque JAMAIS) · `hors_cible` (non négociable seulement : doctorat exigé, programme réservé aux
inscrits d'une université d'un autre pays — Google « degree program in the US / Canada », même en
« preferred » —, dates objectivement impossibles). Toujours purement informatif : aucun écran, tri ni
score. `fit.BLOQUANT` reste un alias de `hors_cible` ; `Gap.niveau` fait foi, `bloquant` / `preavis`
en sont dérivés. `apply_plan.py` refuse `hors_cible` sauf `--force`, laisse passer `a_risque`.

**Pays du diplôme et droit au travail (26/09)** : `requirements.py` extrait aussi
`degree_country` (« pursuing a degree program in the US » → `US`, citation verbatim
obligatoire) et `work_authorization` (`required_no_sponsorship` | `sponsorship_available`,
+ pays). `fit.py` : pays exigé ≠ `identity.enrollment_country` (CH, EPFL) = **bloquant** ;
droit au travail exigé sans sponsoring = **bloquant** sauf pays listé dans `work_rights`
(vide tant que Ben ne l'a pas confirmé) ; sponsoring explicitement proposé (« will provide a
skilled worker visa ») = jamais bloquant. `requirements.py --recheck` ré-analyse les annonces
déjà vues (schéma enrichi) ; `--refit` recalcule les verdicts sans LLM. Tests : `tests/test_fit.py`,
`tests/test_requirements.py`.

### Version de scoring PAR ESPACE et rescore des seuls postes salariés (26/09)

`scoring/version.py` porte une version de prompt **par espace** : `PROMPT_VERSION`
(base, stages et programmes) et `PROMPT_VERSION_BY_SPACE = {"job": "global-v3"}`.
Le barème « type de contrat » du 26/09 (un poste salarié — full-time, new-grad,
graduate, campus full-time, entry-level, junior, PhD — vaut au plus 49, même dans
une firme prioritaire ou d'exception ; une techno manquante ne baisse jamais une
note) ne concerne que `space = job` : bumper cette seule version laisse les
~8 300 stages et les programmes à leur version courante — ils ne passent pas
« stale », le rattrapage de nuit ne les renote pas. `score.py`, `rescore.py` et
`db._has_reusable_score` raisonnent avec `score_versions(profile, model)`
(`space` → version) ; une ligne reçoit la version de son espace.

```bash
cd scraper
uv run python score_diff.py snapshot /tmp/kairo-scores-before-jobs.json
LOG=/tmp/kairo-rescore-jobs.log PIDFILE=/tmp/kairo-rescore-jobs.pid \
  RESCORE_ARGS="--space job --exclude-intern-titles" nohup ./rescore_all.sh &
uv run python score_diff.py compare /tmp/kairo-scores-before-jobs.json   # famille « Stage / intern » identique
```

`rescore.py --space job` restreint le périmètre ; `--exclude-intern-titles` ne
touche jamais aux titres de la famille « Stage / intern » (même regex que
`score_diff.py`, filtre PostgREST `not.imatch`). `RESCORE_ARGS` passe ces options
à `rescore_all.sh` (journal et pid séparés via `LOG` / `PIDFILE`).

## Rattrapage quotidien local (launchd)

Le cron GitHub Actions de 06:00 UTC ingère **sans scorer** (pas de clé API en CI,
choix assumé : tout le LLM reste sur l'abonnement Claude Code). Le rattrapage
tourne sur le Mac : `scraper/nightly_update.sh`, lancé par le LaunchAgent
`com.ben.kairo-nightly` (copie de `scraper/com.ben.kairo-nightly.plist` dans
`~/Library/LaunchAgents/`) **chaque jour à 08:30 heure locale**, et au réveil si
le Mac dormait à cette heure-là (launchd rejoue un `StartCalendarInterval` manqué).

Enchaînement : `rescore_all.sh` (offres sans score, reprise) → `requirements.py
--days 60 --limit 0` (exigences / éligibilité des stages à deadline < 60 j) →
`requirements_report.py` (docs/requirements-report.md). Garde-fous : verrou pid
(`~/Library/Logs/kairo/nightly.pid`, jamais deux instances), `caffeinate -i`
pendant le run, journal lisible `~/Library/Logs/kairo/nightly.log` (+ sorties
brutes `launchd.out` / `launchd.err`).

```bash
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.ben.kairo-nightly.plist   # charger
launchctl print gui/$(id -u)/com.ben.kairo-nightly | grep -E "state|last exit"      # voir
launchctl kickstart gui/$(id -u)/com.ben.kairo-nightly                                # forcer un run
launchctl bootout gui/$(id -u)/com.ben.kairo-nightly                                  # retirer
tail -f ~/Library/Logs/kairo/nightly.log
```

## « Candidater » phase 1 — Greenhouse, dry-run (26/09)

Kairo prépare une candidature Greenhouse jusqu'au bouton *Submit* ; Ben relit et valide
dans l'app (fiche de l'offre → « Dossier de candidature ») ; un exécuteur LOCAL remplit
le formulaire. **Rien ne part sans validation explicite de cette candidature, et le mode
par défaut n'envoie jamais.** Détails et règles : `apply/README.md`, spec
`docs/prompts/PROMPT-CANDIDATER-PHASE-1.md`.

- `apply/profile.yaml` (gitignoré) : profil candidat local — identité, liens, études,
  documents, droit au travail par pays, disponibilités, EEO. Rien d'inventé : « À REMPLIR »
  = champ laissé vide et signalé. Modèle : `apply/profile.example.yaml`.
- `apply/answers.md` : banque de réponses (brouillons tirés de la fiche CV, à valider).
- `scraper/apply/greenhouse.py` : schéma via l'API publique
  `boards-api.greenhouse.io/v1/boards/{token}/jobs/{id}?questions=true` (token lu dans
  `opportunity.source` `ats:greenhouse:<token>`, id dans l'URL).
- `scraper/apply/planner.py` : question → champ connu (source `profile:…`), choix mappé,
  texte libre (banque, adaptée par claude-cli, sources listées), SENSIBLE (EEO, visa :
  « rempli depuis le profil local », jamais la valeur), ATTESTATION (jamais cochée),
  INCONNU (vide + « à remplir par Ben ») ; `role` sémantique par champ ; `dossier_hash`.
- `scraper/apply_plan.py --opportunity <uuid> | --queued` : éligibilité (fit_verdict
  bloquant refusé sauf `--force`), doublon entreprise + intitulé refusé, écrit
  `application.apply_status` (`drafted` / `ready`), `dossier` (jsonb, sans donnée
  sensible), `dossier_hash`. Migration `015_apply_dossier.sql` (additive).
- App : bouton « Préparer la candidature » (offres Greenhouse) → `queued` ; relecture
  champ par champ (valeur, source, drapeau), textes libres éditables, cases d'attestation
  cochées par Ben, **Valider** (hash figé, `approved`) / **Rejeter**.
- `scraper/apply_runner.py` (Playwright, fenêtre visible, profil `~/.kairo/browser-profile`) :
  dossiers `approved` seulement ; remplit (ids de l'API, puis alias par rôle pour les job
  boards personnalisés comme Jane Street, radios stylées, `<select>` chosen, listes
  « maison »), téléverse le CV, capture AVANT envoi (`apply/captures/`), relit les champs
  texte et compare au dossier validé, `--dry-run` PAR DÉFAUT. `--send --max 5` : envoi réel
  (plafond quotidien) ; CAPTCHA / champ introuvable / écart → `needs_human` + notification
  macOS, fenêtre laissée ouverte ; après envoi : capture, `submitted`, carte Pipeline « Candidaté ».

Test du 26/09 (dry-run, Jane Street « Software Engineer » Londres, stage) : 12 champs
remplis, 0 écart, laissés vides : « How did you hear about us? » et « Have you interviewed
with Jane Street before? » (à remplir par Ben), visa visiteur (profil local), université /
major (listes « maison » non ouvertes), langues (absent du formulaire) ; reCAPTCHA présent
→ l'envoi réel demandera la main de Ben. Tests : `tests/test_apply_plan.py`.

## Routage LLM par utilisateur (26/09) et file de jobs

`scoring/routing.py` : `backend_for(email)` — propriétaire (`ALLOWED_EMAIL`) → `claude-cli`
(abonnement, jamais facturé), tout autre utilisateur → `sdk` (crédits API). Deux règles dures,
testées (`tests/test_llm_routing.py`) : le propriétaire ne bascule jamais vers un backend
payant (CLI indisponible = le job attend), un tiers n'utilise jamais l'abonnement. Tous les
scripts obtiennent leur client par `resolve_for_user()` ; `--backend mock` reste possible pour
les tests. File `llm_job` (migration 016) consommée par `llm_worker.py --backend claude-cli`
(LaunchAgent `com.ben.kairo-llm-worker`, toutes les 30 min) et `--backend sdk` (CI, inactif
sans clé). Usage (`llm_usage`) et plafond mensuel (`llm_quota`) pour les jobs facturés
seulement. Doc complète : `docs/LLM-ROUTING.md` ; multi-utilisateur : `docs/MULTI-USER-PLAN.md`.

**Chantier backend LLM (27/09, migration 018)** : `llm_enqueue.py rescore|requirements|deadlines`
enfile un job (idempotent : un seul ouvert par type ; `--if-unscored` en CI après l'ingestion,
`--list` pour voir la file) ; le worker exécute chaque job par PASSES (`rescore.py --limit 0
--max-stale N` jusqu'à « Rien à noter »), lit le JSON d'usage écrit par le script (`--usage-json`)
et pose `llm_job.progress` / `llm_job.usage` — ce que Réglages affiche (« N offres à renoter ·
état · backend · tokens »). Jobs sdk : mode lot (`KAIRO_LLM_BATCH_MODE=1`, Message Batches, reprise
via `llm_job.batch`). `nightly_update.sh` consomme la file (étape 0/3) avant son rescore.
`requirements.py` traite les annonces par lots de 5 (`--batch-size`, ids stricts, relance seule).

Base locale de répétition (jamais la prod) : `./tests/pg/embedded.sh up` (Postgres Homebrew,
stub `auth`, migrations 001→N) puis
`KAIRO_TEST_DB_URL=postgresql://postgres@127.0.0.1:54329/postgres uv run pytest tests/test_*_db.py`.

## Architecture

```
scraper/
├── config.yaml            # requêtes, localisations, sites (scraping)
├── profile.yaml           # profil de scoring : mots-clés, exclusions, zones, seuil
├── .env.example           # variables d'env du client LLM (4 modes)
├── run.py                 # Étape 1 : orchestration, dédoublonnage, CSV brut, rapport
├── deadlines.py           # deadline de candidature lue dans la description (jamais devinée)
├── backfill_deadlines.py  # rattrapage des deadlines en base (dry-run par défaut)
├── deadlines_llm.py       # relecture LLM (claude-cli, gratuit) des annonces sans deadline — citation vérifiée, reprise
├── deadlines_all.sh       # boucle nohup : deadlines_llm.py par passes jusqu'à épuisement, journal /tmp/kairo-deadlines-all.log
├── reset_dropped_scores.py # écartées par les règles à score > 0 → 0 (dry-run par défaut)
├── rescore_all.sh         # boucle nohup : rescore.py --confirm-mass-rescore jusqu'à épuisement, journal /tmp/kairo-rescore-all.log
├── sync_profile_headline.py # headline de profile.yaml → table profile (qui fait foi) ; --apply pour écrire
├── score_diff.py          # photo des scores avant un re-scoring, puis bilan des mouvements par famille de titre
├── me.yaml                # profil RÉEL de Ben (niveau, disponibilité, compétences, projets, documents) — vérité de fit.py
├── requirements.py        # exigences des annonces par LLM (claude-cli, gratuit), citations vérifiées, reprise — module à part
├── fit.py                 # éligibilité (bloquant | ok) et écarts de compétences, déterministe, jamais `score`
├── requirements_report.py # agrégat des exigences → docs/requirements-report.md (quoi coder ensuite, quoi mettre sur le CV)
├── jsearch_report.py      # verdict chiffré après 7 runs du pilote
├── score.py               # Étape 2 : règles → LLM → CSV scoré, rapport
├── sources/
│   ├── base.py            # RawOpportunity (dataclass) + interface Source.fetch()
│   ├── ats.py             # collecteur du registre + Greenhouse/Lever/Ashby/SmartRecruiters
│   ├── registry.py        # registry.yaml + table source_registry -> les boards à parcourir
│   ├── boards/            # un connecteur par plateforme : Eightfold, Workday, Oracle, Jane Street
│   ├── jobspy_source.py   # source JobSpy (Indeed / LinkedIn)
│   └── jsearch.py         # complément RapidAPI optionnel, quota + rotation
├── scoring/
│   ├── rules.py           # pré-filtre gratuit (keep / suspect / drop)
│   ├── llm.py             # client LLM configurable (SDK / CLI / mock) + prompt
│   └── version.py         # empreinte profil + prompt + modèle + provenance
└── output/                # CSV horodatés (gitignored)
```

**Ajouter une entreprise** = une ligne dans `registry.yaml`. **Ajouter une plateforme
de recrutement** = un module dans `sources/boards/` (quatre fonctions, `docs/SOURCES.md` § 3).

**Ajouter une source** (hackathons MLH, bourses, crédits API…) = ajouter un
fichier dans `sources/` avec une classe héritant de `Source` et implémentant
`fetch() -> list[RawOpportunity]`, puis l'enregistrer dans la liste `sources`
de `run.py`.

## Lint

```bash
cd scraper
uv run ruff check .
uv run pytest -q
```
