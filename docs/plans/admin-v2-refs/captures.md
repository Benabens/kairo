# Captures — pages publiques, dashboards/back-offices SaaS de référence

Prises le 11/12/2026 avec Playwright headless (chromium, viewport 1440×900), sur des pages
publiques (produit ou doc) qui montrent une vraie UI de dashboard/back-office — pas des photos
de login ni de hero marketing sans écran. Chaque image est recadrée sur la zone utile, largeur
≤ 1200 px, WebP qualité 70. Complète `sources.md` (recherche documentaire, même chantier).

| # | Fichier | URL source | Ce qu'on y voit | Taille |
|---|---|---|---|---|
| 02 | `02-linear-app-issue-ui.webp` | https://linear.app | Vue d'une issue Linear (« Trip summary ») avec sidebar app, onglets Overview/Activity/Signals/Issues et panneau latéral agent (Chat/Code). | 10,6 Ko |
| 03 | `03-linear-docs-triage-inbox.webp` | https://linear.app/docs/triage | Capture officielle de la doc Linear : boîte Triage avec tickets entrants (Intercom, Sentry) et annotation « Unplanned work centralized in a Triage inbox ». | 11,2 Ko |
| 04 | `04-vercel-observability-dashboard.webp` | https://vercel.com/docs/observability | Panneau Invocations (2XX/4XX/5XX, courbe 1 jour) + colonne Error/Timeout — dashboard observability officiel de la doc Vercel. | 19,5 Ko |
| 05 | `05-posthog-retention-matrix.webp` | https://posthog.com/docs/product-analytics/retention | Matrice de rétention PostHog (cohortes par semaine, dégradé de couleur par taux) avec le panneau de filtres à gauche. | 5,8 Ko |
| 06 | `06-baremetrics-mrr-dashboard.webp` | https://baremetrics.com/ | Trois cartes dashboard : Breakdown (nouveaux/expansions/churns du jour), Monthly Recurring Revenue (graphe empilé), Cash Flow (barres 12 mois). | 12,3 Ko |
| 07 | `07-retool-admin-templates-grid.webp` | https://retool.com/templates/admin-panel | Grille de 6 mockups de templates Retool (Snowflake Dashboard, Property Management, Field Sales, HVAC Service, Library Management, Snowflake Admin Panel) — patterns UI (tableau, carte, détail). | 51,7 Ko |
| 08 | `08-supabase-table-editor.webp` | https://supabase.com/database | Table Editor Supabase réel : toolbar Filter/Sort/Insert, colonnes typées (int8, timestamptz, text, bool), lignes de données. | 40,8 Ko |
| 09 | `09-metabase-ai-dashboard.webp` | https://www.metabase.com/ | Dashboard Metabase avec graphe en barres empilées, graphe « Payments received per quarter by plan », et panneau latéral « Chat with Metabot » (réponse IA + source de données citée). | 21,7 Ko |
| 10 | `10-linear-insights-drilldown.webp` | https://linear.app/features/insights | Deux panneaux Linear Insights côte à côte : tableau « Drill down on any data point » (par assigné, priorité) et nuage de points « Zoom out to narrow in » avec tooltip détail. | 15,1 Ko |

## Écartés (capturés mais rejetés — pas d'UI exploitable)
- `01-stripe-billing-overview`, `11-appsmith-builder-ui`, `12-directus-data-model` : retirés à la relecture (visuel marketing sans écran utile ; éditeur low-code et modèle de données, hors sujet pour une page admin).
- `docs.stripe.com/billing/subscriptions/analytics` : page texte, aucune capture de dashboard visible sur la page.
- `vercel.com/docs/cron-jobs` : cartes de templates génériques, pas de vraie UI de cron.
- `chartmogul.com/subscription-analytics` : bannière cookie persistante (ré-attachée au scroll), impossible à fermer en headless dans le temps imparti.
- `forestadmin.com` : page marketing + diagramme d'architecture, pas de capture d'écran de dashboard/customer 360.
- `stripe.com/dashboard` : redirige vers un formulaire de connexion.
- `vercel.com/` (accueil) et `linear.app/docs/triage` scrolls intermédiaires : hero sans UI, remplacés par de meilleures prises.
- `clerk.com/` : bonne UI mais auth/sign-up, pas un dashboard/back-office — hors périmètre de la demande.

Script de capture (non versionné, hors dépôt) : `/tmp/admin-caps/capture.mjs` + `capture2.mjs`/`capture3.mjs`,
traitement/recadrage : `/tmp/admin-caps/process.py`.
