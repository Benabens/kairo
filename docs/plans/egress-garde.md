# Chantier egress — brief C : garde-fou de quota + logs (branche `egress-garde`)

Objectif : savoir AVANT le mur (relevé quotidien de l'usage Supabase, projection fin de cycle,
alertes 60 % / 80 %, drapeau « mode sobre » à 80 %) et ramener l'ingestion de logs sous 1 Go/mois.
Périmètre : surveillance et logs ; ni les workers ni les lectures de l'app (briefs A et B).

## Étapes

1. [x] Endpoints d'usage de l'API de gestion Supabase (doc officielle) ; jeton : `SUPABASE_ACCESS_TOKEN`
       (absent de Bitwarden au 30/11 : à créer par Ben).
2. [x] `scraper/quota_guard.py` : relevé, projection (cycle du 13 au 13), seuils 60/80 une fois par
       cycle, e-mail ops (Resend, gabarit commun), drapeau mode sobre à 80 %.
3. [x] `scraper/sober.py` : contrat de lecture du drapeau pour les workers (env → base → cache local).
4. [x] Migration : `kairo_config.sober_mode`, `sober_since`, `quota_guard` (état) + test SQL local.
5. [x] Branchement : étape `quota_guard.py` en fin de `cron.py digest` (kairo-digest, 08:15 UTC), `always`.
6. [x] Logs : sentinelle (écrans de l'abonné toutes les 4 h), réglages Postgres de journalisation (doc).
7. [x] Tests sans réseau (projection, seuils, état), ruff, pytest, tests sentinelle.
8. [x] `docs/egress.md` (Garde-fou, Logs), `docs/CRONS.md`, PR vers main (sans fusion).

Critère de fin : PR ouverte, tests verts en local, récapitulatif (fichiers, gain estimé, reste).

## État

- 30/11 : worktree créé, plan écrit.
- 30/11 : tout livré dans la PR (tests locaux verts) ; reste côté Cowork/Ben : jeton
  SUPABASE_ACCESS_TOKEN, migration 232 (ex-230) après le 13/12, premier `--dry-run` (routes /platform/ non
  vérifiées avec un jeton personnel).
