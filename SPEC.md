---
tags: [projet, kairo, spec]
créé: 2026-07-10
---

# Career CRM — Spécification du projet

> CRM personnel de recherche d'opportunités : scraping automatique de jobs, stages, bourses, hackathons et programmes d'excellence, scoring par pertinence, suivi de candidatures type kanban, alertes email.
>
> Objectif secondaire : projet vitrine pour le portfolio GitHub (stack moderne, CI/CD, IA).

---

## 1. Vision

Un outil unique qui remplace la combinaison LinkedIn Alerts + Huntr + tableur + veille manuelle :

1. **Scraper global** qui tourne automatiquement (1×/jour) et agrège toutes les opportunités pertinentes, monde entier.
2. **Tri intelligent** : chaque opportunité reçoit un score de pertinence (0–100) calculé par règles + LLM par rapport à mon profil.
3. **Deux espaces séparés** : *Opportunités* (stages, bourses, hackathons, programmes, crédits API) et *Jobs* (emplois). Même UI, données séparées.
4. **Suivi de candidatures** : kanban par statut (repéré → candidaté → relancé → réponse → entretien → offre / refusé / ghosté / ignoré).
5. **Alertes** : email automatique quand une opportunité dépasse un seuil de score. Déclenchement manuel du scraper possible à tout moment.

## 2. Ce qui existe déjà (et pourquoi ce projet a du sens)

Huntr / Teal / Simplify couvrent le suivi de candidatures mais : pas de scraping automatique proactif, pas de bourses/hackathons/programmes d'excellence, pas de scoring personnalisé, pas self-hosted. Le projet comble exactement ce trou — et c'est l'angle à mettre en avant dans le README.

## 3. Architecture

```
┌─────────────────────────────────────────────────────┐
│  GitHub Actions (cron quotidien + déclenchement     │
│  manuel via workflow_dispatch / bouton UI)          │
│    └── scraper/ (Python)                            │
│         ├── JobSpy → LinkedIn, Indeed, Glassdoor,   │
│         │            Google Jobs (jobs + stages)    │
│         ├── sources custom → bourses, hackathons,   │
│         │   programmes (scrapers ciblés + RSS/API)  │
│         ├── dédoublonnage (hash titre+société+lieu) │
│         ├── scoring: règles → filtre grossier,      │
│         │   puis LLM (Claude Haiku) → score 0-100   │
│         └── écrit dans Supabase + envoie alertes    │
│             email (Resend) si score ≥ seuil         │
└──────────────────────┬──────────────────────────────┘
                       ▼
              ┌─────────────────┐
              │    Supabase     │  Postgres + Auth + API REST
              └────────┬────────┘  + Realtime (feed live)
                       ▼
              ┌─────────────────┐
              │  Next.js (app)  │  déployé sur Vercel
              │  - Feed/Inbox   │  nouvelles trouvailles triées par score
              │  - Kanban       │  suivi candidatures (2 espaces)
              │  - Détail offre │  notes, historique emails, relances
              │  - Réglages     │  profil, mots-clés, seuil d'alerte
              └─────────────────┘
```

**Décisions actées** : Next.js + Supabase + scraper Python (JobSpy), scheduling GitHub Actions, scoring hybride règles + LLM.

### Pourquoi ces choix

- **JobSpy** (https://github.com/speedyapply/JobSpy) : scrape déjà LinkedIn/Indeed/Glassdoor/Google Jobs avec filtres `internship`/`fulltime`, remote, pays. Évite 80 % du travail de scraping jobs. Indeed est la source la plus fiable (pas de rate limit).
- **GitHub Actions** : gratuit et illimité sur repo public (2000 min/mois si privé — largement suffisant pour ~10 min/jour), cron natif, `workflow_dispatch` permet le déclenchement manuel — le bouton "Scanner maintenant" de l'UI appelle l'API GitHub. Note : le cron GitHub peut avoir 5-30 min de retard, sans importance ici.
- **Scoring hybride** : les règles (mots-clés, pays, type) éliminent 90 % du bruit gratuitement ; le LLM ne score que le reste (~50-200 offres/jour → quelques centimes/jour avec Claude Haiku).
- **Supabase free tier** : 500 Mo Postgres, auth intégrée, suffisant pour des années de données.

## 4. Schéma de données (Postgres / Supabase)

```sql
-- Profil de scoring (une seule ligne, la tienne)
profile (
  id uuid pk,
  headline text,            -- ex: "M2 CS, cherche stage ML/full-stack"
  keywords text[],          -- mots-clés positifs
  exclude_keywords text[],
  locations text[],         -- pays/villes acceptés, "remote"
  alert_threshold int       -- score min pour alerte email (ex: 75)
)

-- Toute opportunité scrapée
opportunity (
  id uuid pk,
  space text,               -- 'internship' | 'job'  (les 2 dashboards)
  kind text,                -- 'internship','job','scholarship','hackathon',
                            -- 'excellence_program','api_credits','conference'
  title text, company text, location text, remote bool,
  url text unique,          -- clé de dédoublonnage
  description text,
  salary_min int, salary_max int, currency text,
  source text,              -- 'linkedin','indeed','custom:mlh',...
  posted_at date, deadline date,
  score int,                -- 0-100
  score_reason text,        -- explication LLM (affichée dans l'UI)
  scraped_at timestamptz,
  dedupe_hash text unique
)

-- Suivi de candidature (créé quand tu "actives" une opportunité)
application (
  id uuid pk,
  opportunity_id uuid fk,
  status text,              -- 'saved','applied','followed_up','replied',
                            -- 'interview','offer','rejected','ghosted','ignored'
  applied_at date, last_contact_at date,
  next_action text, next_action_date date,   -- pour les relances
  notes text
)

-- Historique des events (timeline dans la vue détail)
activity (
  id uuid pk, application_id uuid fk,
  type text,                -- 'email_sent','reply','status_change','note'
  content text, created_at timestamptz
)

-- Journal des runs du scraper (page "dernier scan" dans l'UI)
scrape_run (
  id uuid pk, started_at, finished_at,
  trigger text,             -- 'cron' | 'manual'
  new_count int, scored_count int, alerts_sent int, errors jsonb
)
```

## 5. Sources de scraping

| Catégorie | Source | Méthode |
|---|---|---|
| Jobs + stages | LinkedIn, Indeed, Glassdoor, Google Jobs | JobSpy (V1) |
| Jobs tech | Welcome to the Jungle, HN "Who is hiring" | scraper custom / API Algolia HN (V2) |
| Hackathons | MLH, Devpost | scraper custom — pages structurées, faciles (V1.5) |
| Conférences | confs.tech (open source, JSON sur GitHub) | fetch direct (V1.5) |
| Bourses / programmes d'excellence | pages listées à la main + Google Programmable Search | scraper custom + extraction LLM (V2) |
| Crédits API / grants | pages officielles (OpenAI, Anthropic, AWS Activate…) | watcher de pages, diff + LLM (V2) |

Principe : chaque source = un module Python avec la même interface `fetch() -> list[RawOpportunity]`. Ajouter une source = ajouter un fichier.

## 6. Pipeline de scoring

1. **Filtre règles** (gratuit) : exclusion mots-clés interdits, localisations hors périmètre, doublons déjà en base.
2. **Scoring LLM** : prompt = profil (headline, keywords, contexte) + offre → JSON `{score: 0-100, reason: "..."}`. Batch de 20 offres par appel pour réduire les coûts.
3. **Routing** : score ≥ seuil → alerte email immédiate (Resend, template avec lien direct). Tout le reste → feed, trié par score.

## 7. UX (inspiration : Huntr pour le kanban, Linear pour l'esthétique)

- **Feed / Inbox** (page d'accueil) : nouvelles opportunités depuis le dernier passage, carte par offre (titre, société, score en badge coloré, raison du score, deadline). Actions rapides : *Suivre* (→ kanban), *Ignorer*, *Ouvrir l'annonce*.
- **Kanban** : colonnes = statuts, drag & drop, filtre par kind/source/score. Switch en haut : `Stages & Programmes` / `Jobs`.
- **Vue détail** : description, timeline d'activité, notes, date de prochaine relance (badge rouge si dépassée).
- **Header global** : bouton `Scanner maintenant` + timestamp du dernier run + compteur de nouveautés.
- Style : dense, sombre par défaut, raccourcis clavier (j/k pour naviguer le feed, e pour ignorer — à la Superhuman). C'est ce genre de détail qui fait "wow" en portfolio.

## 8. Roadmap

**V1 — cœur fonctionnel (~2-3 semaines de soirées)**
1. Repo + monorepo `app/` (Next.js) + `scraper/` (Python) + workflow GitHub Actions.
2. Scraper JobSpy → Supabase avec dédoublonnage (jobs + stages seulement).
3. Scoring règles + LLM, table `profile` réglable dans l'UI.
4. Feed + kanban (2 espaces) + vue détail + notes.
5. Alertes email Resend + bouton "Scanner maintenant".

**V1.5** : hackathons (MLH/Devpost), conférences (confs.tech), timeline d'activité, relances avec rappels.

**V2** : bourses & programmes d'excellence (extraction LLM), watchers de pages pour les grants/crédits API, stats (taux de réponse, temps moyen de réponse), éventuellement génération de brouillons d'emails de candidature par LLM.

## 9. Coûts

Vercel free + Supabase free + GitHub Actions free + Resend free (100 mails/jour) + LLM ~1-3 €/mois. **Total : ~2 €/mois.**

## 10. Risques & parades

- **Rate limiting LinkedIn/Glassdoor** : s'appuyer surtout sur Indeed (fiable via JobSpy), espacer les requêtes, tolérer l'échec d'une source sans faire échouer le run.
- **Qualité du scoring** : afficher `score_reason` dans l'UI et ajuster le prompt itérativement ; prévoir un feedback 👍/👎 par offre (V2) pour affiner.
- **Scraping ToS** : usage personnel, volumes faibles — risque pratique minime, mais ne pas exposer les données scrapées publiquement (le repo est public, pas la base).
