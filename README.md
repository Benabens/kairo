# Kairo — Career CRM personnel

CRM personnel de détection d'opportunités de carrière : un scraper quotidien agrège
stages, jobs, hackathons, conférences et programmes (crédits API, fellowships…),
un scoring hybride règles + LLM note chaque offre 0-100 pour **mon** profil, et
une app type Linear (inbox triée, kanban de candidatures, alertes email) sert de
poste de pilotage. Mono-utilisateur, self-hosted, ~2 €/mois.

**Stack** : Next.js 15 (App Router) · Supabase (Postgres + Auth magic link + RLS)
· Python 3.12 (JobSpy + sources custom) · GitHub Actions (cron) · Resend ·
Claude Haiku (scoring) · Vercel.

```
app/       Next.js — inbox, kanban 2 espaces, vue détail, réglages (dark, raccourcis j/k/s/e)
scraper/   Python — sources → dédoublonnage → règles → scoring LLM → Supabase → alertes
supabase/  migrations SQL (source de vérité du schéma)
.github/   workflow scrape.yml (cron quotidien 06:00 UTC + déclenchement manuel)
```

## Lancer l'app

```bash
cd app
npm install
npm run dev          # http://localhost:3000
```

Sans configuration, l'app tourne sur des données de démonstration (fixtures).
Avec Supabase configuré, la connexion se fait par **magic link** (email), et
seule l'adresse `ALLOWED_EMAIL` est acceptée — verrou côté serveur **et**
trigger en base qui refuse tout autre signup.

`app/.env.local` :

| Variable | Rôle |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` | projet Supabase (la clé anon ne peut RIEN faire sans session : RLS `authenticated` uniquement) |
| `SUPABASE_SERVICE_ROLE_KEY` | jamais utilisée par le front — présente pour les scripts |
| `ALLOWED_EMAIL` | seule adresse autorisée à se connecter |
| `GITHUB_TOKEN` / `GITHUB_REPO` | optionnel — bouton « Scanner maintenant » (dispatch du workflow) ; sans token le bouton l'explique au lieu d'échouer |

## Lancer le pipeline à la main

```bash
cd scraper
uv sync
uv run python run.py                    # scrape toutes les sources → output/opportunities_*.csv
uv run python score.py                  # règles + scoring LLM → output/scored_*.csv
uv run python ingest.py                 # upsert Supabase (idempotent) + alertes + journal scrape_run
uv run python alerts.py --test          # aperçu (simulation) de l'email d'alerte
```

`scraper/.env` : `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (écriture, bypass RLS),
et en local `ANTHROPIC_BASE_URL` (proxy Claude gratuit via abonnement Max).

Backends de scoring, choisis automatiquement (`--backend auto`) :
clé/proxy Anthropic → CLI Claude Code → mock heuristique. En CI, `--backend none`
ingère **sans** score (jamais de score inventé) ; un run LLM ultérieur note ces
offres sans jamais dégrader un score existant.

## Scan automatique (GitHub Actions)

`.github/workflows/scrape.yml` tourne tous les jours à 06:00 UTC et sur
`workflow_dispatch` (bouton « Scanner maintenant » de l'app, ou
`gh workflow run scrape.yml`).

Secrets à poser sur le repo :

```bash
gh secret set SUPABASE_URL               # déjà posé
gh secret set SUPABASE_SERVICE_ROLE_KEY  # déjà posé
gh secret set ANTHROPIC_API_KEY          # optionnel : scoring LLM en CI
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

## Sources

| Source | Type | Méthode |
|---|---|---|
| Indeed, LinkedIn | jobs + stages | JobSpy |
| MLH (saisons N et N+1) | hackathons | microdata schema.org |
| Devpost | hackathons (filtrés IA/ML/data) | API JSON publique |
| confs.tech | conférences IA/ML/data | JSON open source (GitHub) |
| Pages officielles (AWS Activate, GitHub Student Pack, GSoC, MLH Fellowship, ELLIS…) | crédits API & programmes | watcher curaté |

Ajouter une source = un fichier dans `scraper/sources/` exposant
`fetch() -> list[RawOpportunity]` — dédoublonnage (hash titre+société+lieu **et**
URL), règles et scoring s'appliquent ensuite sans rien toucher d'autre.

## Schéma & sécurité

- Migrations dans `supabase/migrations/` (appliquées via `supabase db push`) :
  `001` tables + RLS, `002` accès anon transitoire (historique), `003` **révocation
  anon** + verrou signup, `004` `alerted_at`.
- Le front lit/écrit en rôle `authenticated` (session magic link) ; le scraper
  écrit en `service_role` ; la clé anon seule ne peut ni lire ni écrire.
