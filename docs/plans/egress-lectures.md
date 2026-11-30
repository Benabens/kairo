# Chantier egress-lectures (30/11/2026) — brief B « Lectures sobres »

Objectif : réduire l'egress Supabase des lectures HORS boucles des workers (`llm_worker`, `copilot_worker`,
`apply_worker`, `capture_worker` = session `egress-workers`) : app, MCP, scraper (nightly, cron, scoring, alertes,
sentinelle…), extension. Cible commune : < 1 Go/mois d'egress, < 1 Go/mois de logs, sans perte de vitesse perçue.
Prod injoignable (402 jusqu'au 13/12) : tout se teste en local.

## Étapes
1. [ ] Inventaire chiffré (sous-agents Sonnet : scraper+sentinelle, app+mcp+extension) → `docs/egress.md`.
2. [ ] Corrections, des plus lourdes aux plus légères (colonnes utiles, textes lourds à la demande, agrégations en
   base, lectures incrémentales, cache court et par compte des vérifications répétées, cache du public).
3. [ ] Tests ciblés (isolation entre comptes des caches, nouvelles RPC en Postgres local) + suites existantes.
4. [ ] tsc / eslint / tests app + mcp ; pytest scraper ; build.
5. [ ] `docs/egress.md` avant → après ; PR vers main (pas de fusion, migrations non appliquées).

## Critère de fin
PR ouverte (prête), tests locaux verts (CI · MCP verte), `docs/egress.md` écrit avec le calcul.

## État
- 30/11 : worktree `worktrees/egress-lectures`, plan écrit, inventaire lancé.
