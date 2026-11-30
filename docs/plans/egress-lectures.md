# Chantier egress-lectures (30/11/2026) — brief B « Lectures sobres »

Objectif : réduire l'egress Supabase des lectures HORS boucles des workers (`llm_worker`, `copilot_worker`,
`apply_worker`, `capture_worker` = session `egress-workers`) : app, MCP, scraper (nightly, cron, scoring, alertes,
sentinelle…), extension. Cible commune : < 1 Go/mois d'egress, < 1 Go/mois de logs, sans perte de vitesse perçue.
Prod injoignable (402 jusqu'au 13/12) : tout se teste en local.

## Étapes
1. [x] Inventaire chiffré (sous-agents Sonnet : scraper+sentinelle, app+mcp+extension) → `docs/egress.md`.
2. [x] Corrections, des plus lourdes aux plus légères (colonnes utiles, textes lourds à la demande, agrégations en
   base, lectures incrémentales, cache court et par compte des vérifications répétées, cache du public).
3. [x] Tests ciblés (isolation entre comptes des caches, nouvelles RPC en Postgres local) + suites existantes.
4. [x] tsc / eslint / tests app + mcp ; pytest scraper ; build.
5. [x] `docs/egress.md` avant → après ; PR vers main (pas de fusion, migrations non appliquées).

## Critère de fin
PR ouverte (prête), tests locaux verts (CI · MCP verte), `docs/egress.md` écrit avec le calcul.

## État
- 30/11 : worktree `worktrees/egress-lectures`, plan écrit, inventaire lancé.
- 30/11 : corrections faites (sauvegarde légère/complète, quasi-doublons en base = 231 NON appliquée,
  classement limité aux comptes avec accès + `--if-changed`, doublons sans relire les décrits, offres
  manuelles sans texte, file du CV, MCP `meilleures_offres` par fenêtres). `docs/egress.md` écrit
  (≈ ÷ 7 en brut sur le périmètre). Suites locales : app 1548/1549 (1 sauté), MCP 728/728, scraper
  3674 OK + 4 échecs déjà présents sur main (coverage_guard, cv_prep_db, registry ×2). Reste : voir
  `docs/egress.md` § Reste (classement incrémental en tête).
