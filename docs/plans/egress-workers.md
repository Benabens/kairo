# Chantier egress-workers (30/11/2026) — workers sans polling

Objectif : plus de sondage en boucle de `llm_job`, `copilot_run`/`copilot_task`, `apply_job`
par les workers (Mac + Railway). Réveil par `LISTEN/NOTIFY`, filet léger toutes les 5 min,
sommeil de 30 min sur 402, LaunchAgents sans `uv run`. Brief A du chantier « egress ».

## Étapes
1. [x] Cartographie des boucles (llm_worker : voie rapide + boucle principale ; copilot_worker ;
   apply_worker ; LaunchAgents capture / copilot / llm / mail-sync).
2. [x] Migration 230 `job_notify` : triggers `pg_notify('kairo_jobs', {t,k,b,due})` sur
   llm_job / copilot_task / apply_job à l'entrée en file (insert, passage à queued/waiting,
   run_after déplacé). Non appliquée.
3. [x] `scraper/wakeup.py` : `Waker` (fil LISTEN, keepalives, ping 5 min, reconnexion avec
   backoff exponentiel plafonné + gigue, réveil à la reconnexion, échéance `due`), `QuotaGate`
   (402 → une ligne, sommeil 30 min), chargement des secrets Bitwarden en process (Mac).
4. [x] Branchement : llm_worker (voie rapide + boucle), copilot_worker, apply_worker ; colonnes
   minimales des lectures de file.
5. [x] LaunchAgents : `.venv/bin/python3` direct.
6. [x] Tests (base embarquée : NOTIFY, filet, reconnexion, 402) + mesure requêtes/heure.
7. [x] PR vers main (ne pas fusionner), récap.

## Critère de fin
Tests verts en local (pytest unitaires + `_db` sur la base embarquée), ruff propre, PR ouverte
avec le chiffrage avant/après et les commandes pour Cowork (variable `KAIRO_LISTEN_DB_URL`,
migration 230, rechargement des LaunchAgents).

## Décisions
- Canal unique `kairo_jobs`, charge utile sans identifiant de compte ni de job.
- Sans URL de connexion (ou connexion perdue) : l'ancien rythme de sondage, rien ne casse.
- Numéro 230 (228 = PR #209, 229 laissé aux autres briefs egress) : renuméroter si collision.

## État (30/11, fin de session)
- Tests : `test_wakeup` 26, `test_wakeup_workers` 20, `test_launchagents` 9, `test_job_notify_db`
  8 (base embarquée, vrai Waker : réveil < 1 s, reprise après `pg_terminate_backend`) ; suite
  scraper complète verte hors 3 échecs déjà présents sur main (`test_registry` ×2,
  `test_coverage_guard` ×1).
- Banc `bench/egress_workers.py` (180 s par mode, file vide) : chiffres dans la PR.
- `kickstart -k` vérifié sur des agents jetables : `uv run` = 2 processus (uv + python), python
  direct = 1 processus après deux `kickstart -k`.
- Reste (Cowork) : migration 230, `KAIRO_LISTEN_DB_URL` (Railway ×3 + Bitwarden), `uv sync`,
  rechargement des LaunchAgents (`docs/WORKERS-REVEIL.md`).
