<p align="left">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/brand/kairo-lockup-dark.svg">
    <img src="docs/brand/kairo-lockup-light.svg" alt="Kairo" height="56">
  </picture>
</p>

# Kairo — Career CRM personnel

[![CI · App](https://github.com/Benabens/kairo/actions/workflows/ci-app.yml/badge.svg)](https://github.com/Benabens/kairo/actions/workflows/ci-app.yml)
[![CI · Scraper](https://github.com/Benabens/kairo/actions/workflows/ci-scraper.yml/badge.svg)](https://github.com/Benabens/kairo/actions/workflows/ci-scraper.yml)
[![Licence MIT](https://img.shields.io/badge/licence-MIT-blue.svg)](LICENSE)

CRM de détection d'opportunités de carrière : un scraper quotidien agrège
stages, jobs, hackathons, conférences et programmes (crédits API, fellowships…),
un scoring hybride règles + LLM note chaque offre 0-100 pour le profil de chaque
compte, et une app type Linear (inbox triée, kanban de candidatures, réseau de
contacts, dossiers de candidature) sert de poste de pilotage. Né mono-utilisateur ;
prêt pour plusieurs comptes depuis le 07/10/2026, inscriptions encore fermées.

**Stack** : Next.js 15 (App Router) · Supabase (Postgres + Auth magic link / Google
+ RLS par compte) · Python 3.12 (JobSpy + sources custom) · GitHub Actions (cron) ·
Railway (workers) · Resend · Claude Haiku 5.5 (scoring) · Vercel.

## État au 09/10/2026

| Quoi | Où en est-on |
|---|---|
| App | en prod sur **https://app.kairocareer.app** (depuis le 09/10, main `9c60300`). Les anciennes adresses `kairo-career.vercel.app` et `app-liart-one-13.vercel.app` redirigent (308). |
| Landing | **https://kairocareer.app** (v3, projet Vercel `kairo-stage`). Une v4 « on suit la bille » existe en local (branche `landing-v4`), rien en ligne. |
| Comptes | plusieurs comptes possibles (catalogue partagé, lecture par compte). Inscriptions **fermées** : un seul compte. Décision de Ben : ouverture directement avec l'offre Pro (PR #20, `docs/OPENING-CHECKLIST.md` sur la branche `opening`). |
| Base | Supabase, migrations en prod : 001-028, 030-036, 040, 041, 050, 051, 070, 071, 072, 080, 081, 083, 084, 087. Seule Cowork les applique. |
| Workers | Railway, un seul projet `kairo` : `kairo-llm-worker` (IA des comptes non propriétaires, `claude-haiku-5-5`, plafond 50 $ / mois) et `kairo-apply` (essai à blanc d'une candidature, envoi réel fermé). |
| Copilote de candidature | **retiré le 02/12/2026** (décision de Ben : Claude ou ChatGPT remplissent les candidatures par le connecteur MCP). Inventaire : `docs/retrait-copilote/INVENTAIRE.md` ; ancienne doc : `docs/archive/copilote/`. |
| Reste côté consoles | DNS Resend (4 enregistrements), Google OAuth (origine + écran de consentement à publier), secrets de sauvegarde. |

L'état qui fait foi pour les agents : [CLAUDE.md](CLAUDE.md). Historique : [docs/HISTORY.md](docs/HISTORY.md).

```
app/           Next.js — inbox, kanban, vue détail, réseau, réglages (dark, raccourcis j/k/s/e) — voir app/README.md
scraper/       Python — sources → dédoublonnage → règles → scoring LLM → Supabase → alertes ; workers (llm_worker, apply_worker)
apply/         profil candidat local du propriétaire (gitignoré) — voir apply/README.md
supabase/      migrations SQL (source de vérité du schéma) + retours arrière
scripts/       exploitation : domaine, sauvegarde, mesures de vitesse, Stripe
.github/       CI (ci-app · ci-scraper · ci-rest) ; scrape · season · backup · models-watch = secours manuel (les crons tournent sur Railway, docs/CRONS.md)
docs/          contrats et guides (TENANCY, DOMAIN, LLM-WORKER, APPLY-CLOUD…) ; docs/prompts/ = briefs donnés aux agents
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
link** (email). Tant que les inscriptions sont fermées (`KAIRO_SIGNUP_OPEN` côté
app, `kairo_config.signup_open` en base), seule l'adresse `ALLOWED_EMAIL` entre —
verrou côté serveur (callback + middleware) et trigger en base qui refuse tout
autre signup. Chaque compte ne lit que ses lignes (RLS `user_id = auth.uid()`,
migrations 030-036, `docs/TENANCY.md`).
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
| `NEXT_PUBLIC_SITE_URL` | optionnel en local — adresse principale : base des URLs absolues (Open Graph, lien magique). En production `deploy.sh` la pose (`https://app.kairocareer.app`) |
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
uv run pytest -q                        # toute la suite (~4 min ; les tests SQL demandent tests/pg/embedded.sh)
```

`scraper/.env` : `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (écriture, bypass RLS),
et en local `KAIRO_LLM_BACKEND=claude-cli` (voir ci-dessous).

## Scoring : le propriétaire sur son abonnement, les autres comptes sur la clé API

Depuis le 26/09 le backend est **routé par compte** (`docs/LLM-ROUTING.md`) — jamais
de score inventé (un lot dont le LLM échoue reste sans score et sera retenté).
Modèle des nouvelles notes : `claude-haiku-5-5` (`scraper/scoring/models.py` fait
foi, veille hebdomadaire `docs/MODELS.md`) ; changer de modèle ne renote pas
l'existant.

| | Propriétaire (Mac de Ben) | Autres comptes |
|---|---|---|
| Backend | `claude-cli` : binaire Claude Code déjà connecté (`claude -p`), **abonnement, aucun appel facturé** | `sdk` : API Claude, clé posée sur Railway seulement |
| Qui note | file `llm_job` consommée par `llm_worker.py` (LaunchAgent, toutes les 30 min) et `nightly_update.sh` (08:30) | service Railway `kairo-llm-worker` (`docs/LLM-WORKER.md`), plafond global `KAIRO_SPEND_CAP_USD` |
| Rattrapage | `uv run python rescore.py --limit 300` | notation quotidienne par compte (`account_score.py`), quota du plan |
| Le cron GitHub | ingère avec les règles seules, puis enfile un `rescore` | — |
| Vercel | n'appelle jamais un LLM (sauf la Capture du Réseau) | idem |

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

## Scan automatique (Railway)

Le scan quotidien (06:00 UTC), la passe saison, la sauvegarde et la veille des modèles tournent en
services cron Railway : `scraper/cron.py` et `docs/CRONS.md` (services,
variables, procédure, surveillance). Les workflows `scrape.yml`, `season.yml`, `backup.yml` et
`models-watch.yml` restent en lancement manuel seulement (`gh workflow run scrape.yml`) ; le scan et la
passe saison y jouent le même `cron.py`. Le bouton « Scanner maintenant » de l'app (propriétaire seul)
lance encore `scrape.yml` : il consomme des minutes GitHub et ne part pas quand il n'en reste plus.

Secrets du dépôt, pour ce secours manuel :

```bash
gh secret set SUPABASE_URL               # déjà posé
gh secret set SUPABASE_SERVICE_ROLE_KEY  # déjà posé
gh secret set ANTHROPIC_API_KEY          # veille des modèles (models-watch.yml)
gh secret set SUPABASE_DB_URL            # sauvegarde (backup.yml, + variable BACKUP_AGE_RECIPIENT) — docs/BACKUP.md
gh secret set JSEARCH_API_KEY            # optionnel : pilote JSearch, 4 appels/jour par défaut
gh secret set RESEND_API_KEY             # optionnel : envoi réel des alertes email
gh secret set KAIRO_ALERT_TO             # optionnel : destinataire des alertes
```

Le scan ingère avec les **règles seules** : les nouvelles offres arrivent avec un
score vide, la notation suit par la file `llm_job`. Sans `RESEND_API_KEY`, les
alertes sont **simulées** dans les logs (`alerts_sent = 0`) et une offre n'est
jamais alertée deux fois (`opportunity.alerted_at`).

Alertes réelles : créer un compte [resend.com](https://resend.com) (gratuit,
100 mails/jour), copier la clé API → variable `RESEND_API_KEY` des services Railway `kairo-scan` et `kairo-season`
(`docs/CRONS.md`). Sans
domaine vérifié, l'expéditeur `onboarding@resend.dev` ne peut écrire qu'à
l'adresse du compte Resend.

## Déploiement (Vercel, Railway)

Production : **https://app.kairocareer.app** (depuis le 09/10/2026 ; les anciennes
adresses `kairo-career.vercel.app` et `app-liart-one-13.vercel.app` redirigent en
308). La landing vit à part sur https://kairocareer.app. Déploiement de l'app par
la CLI uniquement (pas d'intégration Git), depuis un worktree propre :

```bash
vercel login      # une fois par machine
./deploy.sh       # liste blanche d'env vars → vercel deploy --prod → vérification /login
```

Les deux workers (`kairo-llm-worker`, `kairo-apply`) tournent sur Railway, dans
l'unique projet `kairo`, et se redéploient seuls quand `scraper/**` change sur main.

Tout est dans [DEPLOY.md](DEPLOY.md) : variables poussées et exclues
(`DEV_SKIP_AUTH`, service-role), adresses, Railway, secrets GitHub Actions,
routage du scoring, dépannage.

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

## Réseau (contacts, Capture)

Espace **Réseau** de Kairo : contacts, groupes, rappels, **Capture** (note en vrac → fiche
proposée par l'IA, validée par Ben) et liens réseau ↔ offres (« Ton réseau ici » dans la fiche
d'offre, bloc d'Aujourd'hui, filtre Inbox « Avec un contact »). Données dans le schéma Postgres
`reseau` ; rapprochement entreprise ↔ organisation par alias explicites seulement. Référence :
[docs/RESEAU.md](docs/RESEAU.md).

```bash
cd scraper
KAIRO_TEST_DB_URL=postgresql://… uv run pytest tests/test_reseau_db.py tests/test_reseau_bridge_db.py -q  # tests SQL (base locale)
```

## Schéma & sécurité

- Migrations dans `supabase/migrations/`. En prod, **seule Cowork les applique**
  (la session écrit et teste sur un Postgres local, `scraper/tests/pg/embedded.sh`).
  `001` tables + RLS, `002` accès anon transitoire (historique), `003` **révocation
  anon** + verrou signup, `004` `alerted_at`, `008` version de scoring,
  `009` métriques des fournisseurs, `010` **dates d'événement**, `011` relecture LLM des
  deadlines, `012` exigences / éligibilité / écarts de compétences (module à part),
  `013` schéma des contacts (nommé `reseau` par la `024`), `014` propriétaire reconnu
  en base (`public.kairo_is_owner()`), `015` dossier de candidature, `016`, `018`,
  `019` file `llm_job`, `017` facturation Stripe, `020`, `021`, `023`, `024` Réseau,
  `022` chronologie des candidatures, `025`-`026` vue de l'Inbox et RLS évaluée une
  fois par requête, `027` copie du dossier d'avant, `028` enregistrement atomique
  d'une candidature, `030`-`036`
  **plusieurs comptes** (catalogue partagé, lecture par compte, inscription à
  drapeau), `040`-`041` coût de l'IA par compte, `050`-`051` Candidater dans le
  cloud, `070` catalogue public, `071` limites d'abus. En prod mais pas encore dans
  main : `072` garde-fous d'ouverture (PR #20), `080`, `081`, `083`, `084`, `087`
  copilote de candidature (PR #17).
- Sémantique des dates (`010`) : `deadline` = date limite de **candidature**
  uniquement (CFP…) ; `starts_at` / `ends_at` = fenêtre de l'**événement**
  (hackathon, conférence, soumissions). Jamais déduites l'une de l'autre, NULL
  quand la source ne les donne pas. Les événements terminés depuis plus de 7 j
  (d'après `ends_at`) sortent de l'inbox, sauf s'ils sont suivis au kanban.
- Les quasi-doublons (même titre + société + **ville**) ne sont jamais fusionnés
  automatiquement : l'ingestion journalise, `dedupe_cleanup.py --apply` exécute.
- Le front lit/écrit en rôle `authenticated` (session Google ou magic link) : chaque
  compte ne voit que ses lignes, et un compte non propriétaire ne voit du catalogue
  que les sources en liste blanche (`docs/CATALOGUE-PUBLIC.md`). Le scraper et les
  workers écrivent en `service_role`, bornés au compte pour lequel ils agissent ; la
  clé anon seule ne peut ni lire ni écrire.

## Licence

[MIT](LICENSE).
