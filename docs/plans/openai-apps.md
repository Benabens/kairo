# Chantier openai-apps — Kairo dans l'annuaire d'apps ChatGPT (24/11/2026)

Branche `openai-apps`, worktree `worktrees/openai-apps`. Migration 226 (224 et 225 prises par #191, #189), écrite ici, **appliquée par Cowork**.

## Objectif
Tout ce qui est faisable sans Ben pour déposer Kairo sur platform.openai.com (OpenAI dit désormais « plugins »).

## Étapes
1. [x] Exigences OpenAI relues (guide « plugins » du 24/11) → `mcp/docs/annuaire-chatgpt.md`.
2. [x] App : `/login/relecture` (mot de passe, liste blanche `app_metadata.kairo_review_until`, flux OAuth gardé, Turnstile, débit 226, noindex, refus générique) + tests.
3. [~] Migration 226 : `review_login_attempt` + `review_login_throttle` + `review_account_setup` / `review_account_revoke` (service_role) + rollback + test SQL `scraper/tests/test_review_accounts_db.py`. **Test SQL non lancé** : Postgres local et Codex demandent une approbation que la session n'avait pas → à lancer par Cowork avant d'appliquer.
4. [x] `scripts/review-account/setup.sh` + `app/scripts/review-account.mts` : compte de démo rempli, Trousseau, `--dry` (essai à blanc du .mts passé ; le .sh relu, non exécuté : approbation requise).
5. [x] MCP : `/.well-known/openai-apps-challenge`, annotations explicites et justifiées (59 outils HTTP : 22 lecture, 24 destructifs ; `ecrire_cours` (#191) passé destructif au rebase), refus sans accès neutre, `_meta` OpenAI des 5 vues, tests.
6. [x] Dossier `mcp/docs/annuaire-chatgpt.md` + icônes + paquet `npm run openai:package` + plan vidéo.
7. [x] Vérif : `mcp` verify (712/712, build) ; `app` tsc, eslint, 1466 tests (0 échec), build ; PR brouillon.

## Écart au brief (assumé)
Liste blanche = drapeau `kairo_review_until` dans `auth.users.raw_app_meta_data` (posé par l'API Admin, rendu avec la session), pas une table par compte : une table de plus aurait imposé de réécrire le catalogue de l'export (223). La RPC 226 exige ce drapeau avant d'offrir l'accès.

## Critère de fin
Build + tests `mcp/` et `app/` verts, PR brouillon `openai-apps`, récap à Cowork.

## État
Livré en PR brouillon le 25/11. Reste (Cowork) : test SQL 226 puis application, fusion + déploiement, `setup.sh --yes`, jeton `OPENAI_APPS_CHALLENGE`. Reste (Ben) : vérification de l'organisation OpenAI, dépôt, vidéo (`annuaire-chatgpt.md` §§ 10-12).
