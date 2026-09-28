# Kairo — Career CRM personnel

[![CI](https://github.com/Benabens/kairo/actions/workflows/ci.yml/badge.svg)](https://github.com/Benabens/kairo/actions/workflows/ci.yml)
[![Scrape quotidien](https://github.com/Benabens/kairo/actions/workflows/scrape.yml/badge.svg)](https://github.com/Benabens/kairo/actions/workflows/scrape.yml)
[![Licence MIT](https://img.shields.io/badge/licence-MIT-blue.svg)](LICENSE)

CRM personnel de détection d'opportunités de carrière : un scraper quotidien agrège
stages, jobs, hackathons, conférences et programmes (crédits API, fellowships…),
un scoring hybride règles + LLM note chaque offre 0-100 pour **mon** profil, et
une app type Linear (inbox triée, kanban de candidatures, alertes email) sert de
poste de pilotage. Mono-utilisateur et self-hosted ; infrastructure gratuite ou
quasi gratuite, coût LLM variable et borné par quota.

**Stack** : Next.js 15 (App Router) · Supabase (Postgres + Auth magic link + RLS)
· Python 3.12 (JobSpy + sources custom) · GitHub Actions (cron) · Resend ·
Claude Haiku (scoring) · Vercel.

```
app/           Next.js — inbox, kanban, vue détail, réglages (dark, raccourcis j/k/s/e) — voir app/README.md
scraper/       Python — sources → dédoublonnage → règles → scoring LLM → Supabase → alertes
supabase/      migrations SQL (source de vérité du schéma)
.github/       ci.yml (ruff + pytest, tsc + eslint + build) · scrape.yml (cron 06:00 UTC + manuel)
docs/prompts/  briefs successifs donnés aux agents de code (historique du projet)
```

| Aujourd'hui | Pipeline |
|---|---|
| ![Aujourd'hui](mockups/screens/claude-v3-aujourdhui.png) | ![Pipeline](mockups/screens/claude-v3-pipeline.png) |

## Lancer l'app

```bash
cd app
npm install
npm run dev          # http://localhost:3000
```

Sans configuration, l'app tourne sur des données de démonstration (fixtures).
Avec Supabase configuré, la connexion se fait par **Google** (« Continuer avec
Google », à activer une fois par Ben : `docs/AUTH-GOOGLE.md`) ou par **magic
link** (email) ; seule l'adresse `ALLOWED_EMAIL` est acceptée — verrou côté
serveur (callback + middleware), trigger en base qui refuse tout autre signup,
et RLS qui n'ouvre les tables qu'au JWT portant cette adresse (migration 014).
Les sessions durent des semaines : le middleware rafraîchit le jeton, et un
401 PostgREST transitoire (« JWT issued at future », décalage d'horloge) est
réessayé au lieu de déconnecter (`app/src/lib/auth-retry.ts`, `npm test`).

`app/.env.local` :

| Variable | Rôle |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` | projet Supabase (la clé anon ne peut RIEN faire sans session : RLS `authenticated` uniquement) |
| `SUPABASE_SERVICE_ROLE_KEY` | jamais utilisée par le front (sauf bypass dev local) — présente pour les scripts. **Jamais poussée sur Vercel** (`deploy.sh` l'exclut) |
| `ALLOWED_EMAIL` | seule adresse autorisée à se connecter |
| `GITHUB_TOKEN` / `GITHUB_REPO` | optionnel — bouton « Scanner maintenant » (dispatch du workflow) ; sans token le bouton l'explique au lieu d'échouer |
| `NEXT_PUBLIC_SITE_URL` | optionnel — domaine custom : base des URLs absolues (Open Graph, lien magique). Sur Vercel sans domaine custom, `VERCEL_PROJECT_PRODUCTION_URL` prend le relais |
| `DEV_SKIP_AUTH=true` | optionnel, dev local uniquement : saute le magic link. Inopérant en production (`NODE_ENV`) **et** dès que l'hôte de la requête n'est pas local (tunnel, IP LAN). **Jamais poussée sur Vercel** |

## Lancer le pipeline à la main

```bash
cd scraper
uv sync
uv run python run.py                    # scrape toutes les sources → output/opportunities_*.csv
uv run python score.py                  # règles + scoring LLM → output/scored_*.csv
uv run python ingest.py                 # upsert Supabase (idempotent) + alertes + journal scrape_run
uv run python alerts.py --test          # aperçu (simulation) de l'email d'alerte
uv run python rescore.py --limit 300    # rattrapage du backlog par lots (--dry-run : plan seul)
uv run python dedupe_cleanup.py         # dry-run des quasi-doublons (--apply pour fusionner)
uv run python backfill_dates.py         # dry-run des dates d'événement (--apply, --purge-past)
uv run python backfill_deadlines.py     # dry-run des deadlines lues dans les descriptions (--apply)
uv run python deadlines_llm.py --limit 200   # relecture LLM (claude-cli, gratuit) des annonces sans deadline, reprise par lots
nohup ./deadlines_all.sh > /dev/null 2>&1 &  # TOUT le backlog deadlines en fond (journal /tmp/kairo-deadlines-all.log)
uv run python reset_dropped_scores.py   # écartées par les règles à score > 0 → 0 (--dry-run : liste seule)
uv run python sync_profile_headline.py --apply   # headline de profile.yaml → table profile (qui fait foi) → toutes les notes « stale »
nohup ./rescore_all.sh > /dev/null 2>&1 &        # re-scoring COMPLET en fond (journal /tmp/kairo-rescore-all.log) ; score_diff.py pour le bilan
uv run python requirements.py           # exigences des stages à deadline < 60 j (claude-cli, gratuit) — module à part
uv run python requirements_report.py    # agrégat → docs/requirements-report.md : quoi coder ensuite, quoi mettre sur le CV
uv run pytest -q                        # 98 tests
```

`scraper/.env` : `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (écriture, bypass RLS),
et en local `KAIRO_LLM_BACKEND=claude-cli` (voir ci-dessous).

## Scoring : local gratuit (claude-cli) vs CI/prod (ANTHROPIC_API_KEY)

Deux chemins, même code, choisis par l'environnement — jamais de score inventé
dans les deux cas (un lot dont le LLM échoue reste sans score et sera retenté).

| | Local / démo quotidienne | CI / déploiement |
|---|---|---|
| Backend | `claude-cli` : binaire Claude Code déjà connecté (`claude -p`), **abonnement, aucun appel facturé** | `sdk` : API Claude officielle via `ANTHROPIC_API_KEY` (secret Actions) |
| Réglage | `KAIRO_LLM_BACKEND=claude-cli` dans `scraper/.env` (ou `--backend claude-cli`) | `gh secret set ANTHROPIC_API_KEY` — le workflow passe `--backend sdk` |
| Rattrapage | `uv run python rescore.py --limit 300` | step « Rattrapage » de `scrape.yml`, plafonds `KAIRO_MAX_*` |
| Sans backend | le script s'arrête (code 2), rien n'est écrit | run « règles seules », offres ingérées avec score vide |

`rescore.py` note d'abord les offres **sans score** (les plus récentes en
premier, `--limit` par run, `0` = tout), puis jusqu'à `--max-stale` offres notées
avec une ancienne stratégie (mots-clés, prompt, modèle, ou score heuristique) —
**les mieux notées d'abord**, car ce sont elles qui faussent le haut du
classement. Le compte-rendu final dit comment les notes ont bougé (moyenne
avant → après, hausses / baisses, anciens 90+ confirmés par le LLM ou non).

**Score provisoire (repli heuristique).** Quand le LLM est indisponible lors
d'un run local (`score.py --on-llm-failure mock`, défaut hors CI), l'offre reçoit
un score de **repli** calculé sur le titre et la société seulement, marqué
`[heuristique]` dans `score_reason`. Ce repli est **plafonné à 79** (jamais
« Très bon » ni « Excellent », paliers réservés aux vraies évaluations), l'UI
l'affiche comme **provisoire** (badge pointillé `72~`, étiquette « provisoire »
dans la ligne et la fiche, « Pourquoi ce score · provisoire ») et, à score égal,
la vraie évaluation passe devant. `rescore.py` les remplace par une vraie note
(population « ancienne stratégie »). Le 17/09, 3 077 offres portaient un tel
score (26 à 100 en tête de l'Inbox) : renotées par `claude-cli`, gratuitement.
Lots de 20, `--workers 3` en parallèle (~250 offres/min via la CLI, sans
réflexion étendue comme l'API), écriture ligne à ligne : **Ctrl-C puis relance
reprend là où on s'est arrêté**, une offre n'est jamais notée deux fois, et le
run s'arrête seul après `--max-failures` lots ratés d'affilée. Le compte-rendu
affiche les meilleures notes du lot et ce qui reste en base.

Le scoring est incrémental : si une offre possède déjà un vrai score en base,
il est réutilisé par empreinte ou URL. Seules les nouvelles offres appellent le
LLM. **Plafonds de coût** (variables de repo) : `KAIRO_MAX_NEW_SCORES` (500
nouveautés/run) et `KAIRO_MAX_RESCORE_STALE` (100 offres à ancienne
stratégie/run — changer un mot-clé dans Réglages invalide les scores, le
rattrapage est progressif). Renoter tout d'un coup exige une confirmation
explicite : input `mass_rescore` du workflow ou `rescore.py --confirm-mass-rescore`
(coût estimé affiché, `--dry-run` disponible).

Dans **Réglages**, chaque champ porte un badge d'effet : « Exclut des offres »
(seuls les mots-clés exclus et `exclude_locations` — vide — écartent une offre :
score 0, jamais supprimée, visible sous « Écartées » et dans ⌘K) ou « Note
seulement » (intitulé, mots-clés recherchés, localisations) ; le seuil d'alerte
ne pilote que l'email. L'intitulé s'édite dans une zone multi-lignes qui grandit
avec le texte ; les longues listes se replient (« Afficher les N autres »).

## Échéances (deadline de candidature)

Les sources ne fournissent presque jamais la date limite de candidature : au
17/09, `deadline` était NULL sur 100 % des stages et des jobs. Le scraper la
lit désormais **dans la description** quand l'annonce l'écrit en clair
(`scraper/deadlines.py`, appelé par `run.py`) : « Application deadline:
September 30, 2026 », « Closing date: 25th September 2026 », « Date limite de
candidature : 6 octobre 2026 », formes NL/DE/ES. Règles : une formule de
clôture explicite suivie d'une date **avec son année** dans la même phrase ;
un « 8/12/2026 » ambigu n'est retenu que si une seule lecture est compatible
avec la date de publication ; rien n'est jamais déduit, ni sur un événement
(hackathon, conférence : leurs dates vivent dans `starts_at`/`ends_at`).

Couverture réelle : seules les annonces **avec description** sont lisibles
(Indeed, ATS ; LinkedIn n'en fournit pas sans `linkedin_fetch_description`,
coûteux en rate-limit), et une petite fraction d'entre elles donne une date —
le backfill du 17/09 en a rempli 101 sur ~16 000 offres. L'Inbox reste utile
sans : tri « Échéance » = dates connues d'abord (la plus proche en tête), puis
le reste par score, puis les dépassées ; filtre « Avec échéance connue »,
« Dans les 7 / 30 jours », « Sans échéance ».

**Relecture LLM (option B, 17/09).** Ce que les règles ratent, un LLM local et
gratuit le relit : `scraper/deadlines_llm.py`, backend **`claude-cli` uniquement**
(abonnement Claude Code, aucun appel facturé, jamais en CI — un backend facturé
est refusé). Périmètre : les annonces **avec description mais sans deadline**,
hors événements et hors écartées, les mieux notées d'abord ; les annonces
LinkedIn sans description restent hors périmètre (aller chercher leurs
descriptions — option A — a été écarté : rate-limit). Le LLM ne voit que des
extraits autour des signaux de date et doit **citer** la phrase ; la
validation retrouve la citation mot pour mot dans l'annonce, exige jour et
mois écrits (l'année seule peut venir de la date de publication) et refuse
« rolling / until filled », « end of October », les dates de début, de diplôme
ou de publication, les écritures ambiguës (« 8/12/2026 »), les dates
incohérentes et tout doute du LLM — rien n'est jamais inventé. Chaque annonce
relue est marquée (`deadline_llm_checked_at`, migration 011), trouvée ou non :
relancer la commande **reprend** là où elle s'est arrêtée. Premier lot du 17/09 :
1 000 annonces relues en 5 min 30 (278 sans aucune date dans le texte, relues
sans appel), **44 deadlines gagnées** — « Please complete your application
before October 9, 2026 » (Google), « The closing date for applications is
September 28 » (Barclays), « Applications are due at 11:59PM ET on Thursday,
October 1, 2026 » (BCG) — 4 propositions refusées par la validation
(« 10/12/2026 » ambigu, « Advertising End Date », confiance basse, hors
fenêtre) ; 169 deadlines en base (125 avant). **Tout le backlog (17/09, #25)** :
`deadlines_all.sh` (boucle `nohup`, voir plus bas) a relu les 4 398 annonces
restantes en 15 passes de 300 et 23 min (3 workers, 0 lot en échec) :
**166 deadlines gagnées** (164 Indeed, 2 ATS — Google « Please complete your
application before February 26, 2027 », RBC « Application Deadline:
2026-10-15 », TNO « until the 31st of July 2026 », « Je kunt reageren t/m
1 september 2026 »…), 95 propositions refusées par la validation (50 « pas une
clôture » — début de contrat, diplôme… —, 18 confiance basse, 9 mois absent de
la citation, 7 citation introuvable, 4 date citée différente, 3 jour absent,
2 hors fenêtre, 2 ambiguës). **338 deadlines en base** (206 stages / 7 825,
95 jobs / 8 038, 37 programmes / 581), 0 annonce à relire : les prochaines
viendront du scan quotidien (relancer `nohup ./deadlines_all.sh &`).

**Exigences et éligibilité (17/09, module À PART).** Un stage Sony noté 85 remontait en
tête des Échéances alors qu'il exige un MSc en cours et 6 mois à temps plein dès
octobre 2026 — infaisable pour un BA3 avec assistanat. `scraper/requirements.py`
(claude-cli uniquement) extrait les exigences des annonces avec **citation
vérifiée mot pour mot** (sinon jetée, jamais rien d'inventé), `scraper/fit.py`
(déterministe, testé) les confronte au profil réel `scraper/me.yaml` et produit
deux lectures séparées : l'**éligibilité** (`fit_verdict` bloquant | ok — seulement
l'administratif et le calendaire) et les **écarts de compétences** (`skill_gaps`,
purement informatifs : C++, computer vision… avec la phrase de l'annonce). Rien
de tout cela ne touche au score, au tri ni aux écrans existants. Le livrable est
l'**agrégat** `docs/requirements-report.md` (`requirements_report.py`) : quelles
exigences reviennent le plus, lesquelles les projets couvrent déjà, lesquelles
manquent — avec le nombre d'offres et une citation d'exemple. Premier run (17/09) :
148 stages à deadline < 60 j analysés en 10 min (claude-cli, 0 appel en échec, 242
exigences jetées faute de citation). Avec le profil réel tranché par Ben (BA3, un
semestre libérable, seul un début avant février 2027 bloque « par préavis », matières du
cursus distinguées des technos) : **38 bloquantes** (master requis × 15, dernière année
de bachelor × 7, doctorat × 4, préavis × 12), 110 ok ; 577 exigences distinctes, en tête
des technos manquantes SQL (31 offres), C++ (29), JavaScript (27), Go (22), AWS (14) ;
relevé de notes demandé par 30 annonces. Doc détaillée : `scraper/README.md` « Exigences,
éligibilité et écarts de compétences ».

```bash
cd scraper
uv run python backfill_deadlines.py            # dry-run : ce qui serait rempli, avec extraits
uv run python backfill_deadlines.py --apply    # écrit les deadlines manquantes (jamais d'écrasement)
uv run python deadlines_llm.py --dry-run       # plan de la relecture LLM (annonces jamais relues)
uv run python deadlines_llm.py --limit 200     # relit 200 annonces (claude-cli, gratuit), reprise par lots
nohup ./deadlines_all.sh > /dev/null 2>&1 &    # tout le backlog en fond, survit au terminal — tail -f /tmp/kairo-deadlines-all.log
```

## Scan automatique (GitHub Actions)

`.github/workflows/scrape.yml` tourne tous les jours à 06:00 UTC et sur
`workflow_dispatch` (bouton « Scanner maintenant » de l'app, ou
`gh workflow run scrape.yml`).

Secrets à poser sur le repo :

```bash
gh secret set SUPABASE_URL               # déjà posé
gh secret set SUPABASE_SERVICE_ROLE_KEY  # déjà posé
gh secret set ANTHROPIC_API_KEY          # optionnel : scoring LLM en CI
gh secret set JSEARCH_API_KEY            # optionnel : pilote JSearch, 4 appels/jour par défaut
gh secret set RESEND_API_KEY             # optionnel : envoi réel des alertes email
gh secret set KAIRO_ALERT_TO             # optionnel : destinataire des alertes
```

Sans `ANTHROPIC_API_KEY`, le run **réussit quand même** : offres ingérées avec
score vide + avertissement dans le récapitulatif. Sans `RESEND_API_KEY`, les
alertes sont **simulées** dans les logs (`alerts_sent = 0`) et une offre n'est
jamais alertée deux fois (`opportunity.alerted_at`).

Alertes réelles : créer un compte [resend.com](https://resend.com) (gratuit,
100 mails/jour), copier la clé API → `gh secret set RESEND_API_KEY`. Sans
domaine vérifié, l'expéditeur `onboarding@resend.dev` ne peut écrire qu'à
l'adresse du compte Resend.

## Déploiement (Vercel)

Production : **https://app-liart-one-13.vercel.app**. Déploiement par la CLI
uniquement (pas d'intégration Git) :

```bash
vercel login      # une fois par machine
./deploy.sh       # liste blanche d'env vars → vercel deploy --prod → vérification /login
```

Tout est dans [DEPLOY.md](DEPLOY.md) : variables poussées et exclues
(`DEV_SKIP_AUTH`, service-role), domaine custom, secrets GitHub Actions,
scoring local gratuit vs CI, dépannage.

## Sources

| Source | Type | Méthode |
|---|---|---|
| Greenhouse, Lever, Ashby, SmartRecruiters | jobs + stages mondiaux | APIs publiques des pages carrières officielles |
| Indeed, LinkedIn | jobs + stages | JobSpy |
| JSearch | complément/fallback mesuré | RapidAPI, 4 requêtes stratégiques/jour par défaut |
| MLH (saisons N et N+1) | hackathons | microdata schema.org |
| Devpost | hackathons SWE/data/AI/cyber/fintech/cloud/deep tech | API JSON publique |
| confs.tech | conférences CS, systèmes, cyber, data, cloud et langages | JSON open source (GitHub) |
| Pages officielles (AWS Activate, GitHub Student Pack, GSoC, MLH Fellowship, ELLIS…) | crédits API & programmes | watcher curaté |

Ajouter une source = un fichier dans `scraper/sources/` exposant
`fetch() -> list[RawOpportunity]` — dédoublonnage (hash titre+société+lieu **et**
URL), règles et scoring s'appliquent ensuite sans rien toucher d'autre.

Les entreprises suivies directement sont déclarées dans la section `ats` de
`scraper/config.yaml` : **35 boards officiels** vérifiés (frontier AI, big tech,
quant/trading, fintech, cyber et deep tech). Ce socle n'utilise aucun fournisseur de données
payant : il interroge les boards publics des employeurs et filtre les titres
avant le scoring. Le périmètre inclut SWE, data, AI/ML, cybersécurité, quant et
trading, fintech, systèmes et robotique. Les marchés JobSpy couvrent actuellement
30 recherches géographiques : Amérique du Nord, Europe, Israël, Inde, Chine,
Hong Kong, Singapour, Émirats, Japon, Corée, Taïwan et Australie.

JSearch reste un **pilote optionnel** : sans `JSEARCH_API_KEY`, aucun appel. Avec
la clé, quatre recherches tournent chaque jour sur un marché prioritaire différent.
Le gain net et la fraîcheur sont stockés dans `scrape_run.source_metrics`. Après
sept runs, `uv run python jsearch_report.py` recommande de le garder uniquement
si le lift atteint 10 % ou si les offres sont nettement plus fraîches.

## Audit design (25/09/2026)

Rapport : `docs/audit-design-2026-09.md` — verdict AI slop (franc), scores (Nielsen, impeccable audit, StyleSeed), preuves
navigateur, la liste des problèmes objectifs corrigés (contrastes, échelle typo, responsive 390/1440, accessibilité, tokens)
et les propositions subjectives S1-S14 laissées à la décision de Ben. Captures avant / après : `docs/audit-2026-09/`.
`DESIGN.md` est régénéré depuis `app/src/app/globals.css` et documente les règles de contraste (ink-4 seulement sur
app / side / panel) et le plancher typographique (11 px).

## Pont Trame (réseau de contacts) — prêt, non basculé

Trame (le CRM de networking de Ben, dépôt `../trame`) doit rejoindre le
projet Supabase de Kairo dans un schéma `trame` (option A de
[docs/PONT-TRAME.md](docs/PONT-TRAME.md)). Une offre affiche alors, dans sa
fiche, « Ton réseau ici » : les contacts connus chez l'employeur. Le
rapprochement passe **uniquement** par une table d'alias explicites
(`trame.organization_alias`, clé normalisée par
`trame.organization_match_key`) — jamais de fuzzy matching ; sans alias, la
fiche propose « Lier « X » à une organisation Trame ».

```bash
cd scraper
uv run python import_trame.py export --trame-env ../../trame/app/.env.local   # lecture seule → output/trame-export-<date>.json
uv run python import_trame.py import --snapshot output/trame-export-….json \
  --db-url postgresql://… --owner-email abensur.benjamin@gmail.com --skip-seed --dry-run
KAIRO_TEST_DB_URL=postgresql://… uv run pytest tests/test_trame_bridge_db.py -q  # tests SQL (base locale)
```

Migration `013_trame_schema.sql` écrite et répétée hors prod, **pas encore
appliquée** ; depuis le 28/09, Trame est fusionné dans Kairo (espace Réseau, `docs/RESEAU-FUSION.md`) : plus de lien sortant. Étapes
de bascule, tests faits et risques : [docs/PONT-TRAME-BASCULE.md](docs/PONT-TRAME-BASCULE.md).

## Schéma & sécurité

- Migrations dans `supabase/migrations/` (appliquées via `supabase db push`) :
  `001` tables + RLS, `002` accès anon transitoire (historique), `003` **révocation
  anon** + verrou signup, `004` `alerted_at`, `008` version de scoring,
  `009` métriques des fournisseurs, `010` **dates d'événement**, `011` relecture LLM des
  deadlines, `012` exigences / éligibilité / écarts de compétences (module à part),
  `013` schéma `trame` (pont Trame), `014` **RLS = rôle `authenticated` ET adresse du
  propriétaire** (`public.kairo_is_owner()`, défense en profondeur pour Google).
- Sémantique des dates (`010`) : `deadline` = date limite de **candidature**
  uniquement (CFP…) ; `starts_at` / `ends_at` = fenêtre de l'**événement**
  (hackathon, conférence, soumissions). Jamais déduites l'une de l'autre, NULL
  quand la source ne les donne pas. Les événements terminés depuis plus de 7 j
  (d'après `ends_at`) sortent de l'inbox, sauf s'ils sont suivis au kanban.
- Les quasi-doublons (même titre + société + **ville**) ne sont jamais fusionnés
  automatiquement : l'ingestion journalise, `dedupe_cleanup.py --apply` exécute.
- Le front lit/écrit en rôle `authenticated` (session Google ou magic link, adresse
  = propriétaire) ; le scraper écrit en `service_role` ; la clé anon seule ne peut ni
  lire ni écrire.

## Licence

[MIT](LICENSE).
