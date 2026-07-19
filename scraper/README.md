# Vigie — scraper (Étapes 1 & 2 : scraping → CSV → scoring)

- **Étape 1** — `run.py` : scrape jobs & stages depuis **Indeed & LinkedIn** (via
  [python-jobspy](https://github.com/speedyapply/JobSpy)), dédoublonne, et écrit
  un **CSV brut** dans `output/opportunities_*.csv`.
- **Étape 2** — `score.py` : applique un **pré-filtre à règles** (gratuit) puis
  un **scoring LLM** (Claude Haiku) sur ce CSV, et écrit `output/scored_*.csv`
  trié par pertinence (score 0-100 + raison + `kind` corrigé).

> Toujours minimal : **pas** de base de données, **pas** d'alertes, **pas** de
> cron. Ces briques viennent ensuite.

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
4. écrit `output/opportunities_YYYYMMDD_HHMM.csv` ;
5. imprime un compte-rendu : nb par source, par type, après dédoublonnage,
   incidents.

## Configurer le scraping

Tout se règle dans [`config.yaml`](config.yaml) :

- `sites` : sous-ensemble de `[indeed, linkedin]`. **Indeed** est le plus fiable ;
  **LinkedIn** rate-limite souvent (un compteur à 0 dans le rapport = source
  bloquée). Glassdoor/Google ont été retirés (0 résultat à l'étape 1).
- `queries` : mots-clés + `kind` (`internship` / `job`) + `job_type` JobSpy.
- `locations` : `location` + `country_indeed`. « Remote » est **contraint par
  pays cible** (FR/CH/UK/US) — sinon LinkedIn ramène un « Remote » mondial.
- `results_wanted`, `hours_old`, `delay_seconds`.

## Scoring (Étape 2)

```bash
cd scraper
uv run python score.py                    # dernier output/opportunities_*.csv, backend auto
uv run python score.py output/xxx.csv     # fichier précis
uv run python score.py --backend mock     # force l'heuristique locale (aucun réseau)
```

Le run : **règles** (écarte le bruit géo + métiers hors-sujet, marque
« suspects » les incohérences) → **LLM** (lots de ~20, JSON strict) →
`output/scored_YYYYMMDD_HHMM.csv` (colonnes Étape 1 + `score`, `reason`,
`kind_corrigé`, `rule_action`, `rule_flags`), trié par score décroissant.
Le profil de scoring vit dans [`profile.yaml`](profile.yaml).

### Client LLM — configurable par variables d'env (cf. [`.env.example`](.env.example))

Le code ne change **jamais** entre local et prod ; on ne fait que renseigner les
variables. Ordre de priorité en mode `auto` :

| Priorité | Variables                                   | Backend                                   |
| -------- | ------------------------------------------- | ----------------------------------------- |
| 1        | `ANTHROPIC_API_KEY`                         | API Claude officielle (SDK `anthropic`)   |
| 2        | `ANTHROPIC_BASE_URL` (+ `ANTHROPIC_AUTH_TOKEN`) | Proxy compatible Anthropic (SDK)      |
| 3        | *(aucune)* + binaire Claude Code présent    | `claude -p` local, **déjà authentifié**   |
| 4        | *(rien de disponible)*                      | **Mock déterministe** (heuristique)       |

- **Aujourd'hui** : sans clé ni proxy, le scoring passe par le **Claude Code
  local** (gratuit) — ou par le mock si le binaire est absent.
- **Demain** : il suffit d'exporter une vraie `ANTHROPIC_API_KEY` pour basculer
  sur l'API officielle, sans toucher au code.
- Modèle réglable via `VIGIE_LLM_MODEL` (défaut `claude-haiku-4-5`), backend
  forçable via `--backend {auto,sdk,claude-cli,mock}`.

Si le LLM est **indisponible**, le run bascule en **mock** et le signale
clairement dans le compte-rendu.

## Architecture

```
scraper/
├── config.yaml            # requêtes, localisations, sites (scraping)
├── profile.yaml           # profil de scoring : mots-clés, exclusions, zones, seuil
├── .env.example           # variables d'env du client LLM (4 modes)
├── run.py                 # Étape 1 : orchestration, dédoublonnage, CSV brut, rapport
├── score.py               # Étape 2 : règles → LLM → CSV scoré, rapport
├── sources/
│   ├── base.py            # RawOpportunity (dataclass) + interface Source.fetch()
│   └── jobspy_source.py   # source JobSpy (Indeed / LinkedIn)
├── scoring/
│   ├── rules.py           # pré-filtre gratuit (keep / suspect / drop)
│   └── llm.py             # client LLM configurable (SDK / CLI / mock) + prompt
└── output/                # CSV horodatés (gitignored)
```

**Ajouter une source** (hackathons MLH, bourses, crédits API…) = ajouter un
fichier dans `sources/` avec une classe héritant de `Source` et implémentant
`fetch() -> list[RawOpportunity]`, puis l'enregistrer dans la liste `sources`
de `run.py`.

## Lint

```bash
cd scraper
uv run ruff check .
```
