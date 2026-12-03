# Chantier : retrait du copilote (02/12/2026)

Brief : `~/.cowork-bridge/briefs/kairo-retrait-copilote.md`. Décision de Ben (02/12) : le copilote
(extension Chrome + services qui remplissent les formulaires) n'est pas utilisé ; Claude ou ChatGPT
remplissent les candidatures via le connecteur MCP. On retire ce qui ne sert qu'au copilote.

Branche `retrait-copilote`, worktree `worktrees/sans-copilote`.

## Critère de fin (vérifiable)
- PR fusionnée : tsc + eslint + tests + build de l'app verts, `uv run pytest` du scraper vert,
  CI · MCP verte ; plus aucune route `/api/copilot*` ni écran du copilote ; MCP intact (mêmes outils).
- Migration de retrait écrite + testée en local, NON appliquée, notée dans `docs/CHANTIERS.md`.
- Service Railway `kairo-copilot` arrêté (déploiement retiré, sans suppression) ; LaunchAgent
  `com.ben.kairo-copilot-worker` déchargé (plist mise de côté, pas supprimée).
- App déployée, MCP redéployé, vérifiés.

## Étapes
1. Inventaire (3 sous-agents Sonnet : scraper, app, SQL/infra/docs) → `docs/retrait-copilote/INVENTAIRE.md`.
2. Retrait côté scraper (worker, bancs, tests copilote-only ; logique partagée avec le planificateur gardée).
3. Retrait côté app (routes, libs, composants, Réglages › Copilote, pages aide/legal extension, textes).
4. Fonction edge `copilot-pair`, `extension/`, docs, CI, deploy.sh, Dockerfile.copilot.
5. Migration de retrait (écrite + testée, non appliquée) + rollback.
6. Vérifs locales, relecture, PR, CI, fusion, déploiement app + MCP, arrêt des services.

## État
- [x] 1. Inventaire lancé ; Railway vérifié : `copilote-relay` = projet de l'app macOS/iOS
  « Copilote » (`~/Projects/copilote-ios`), PAS Kairo → on n'y touche pas.
- [x] 2-4. Retrait scraper, app, MCP (textes), extension, `copilot-pair`, CI, deploy.sh, docs (archivées
  dans `docs/archive/copilote/`) — inventaire : `docs/retrait-copilote/INVENTAIRE.md`.
- [x] 5. Migration 234 + retour arrière écrits et testés en local (NON appliqués ; tests `*_db` verts à la
  233 et à la 234 ; retour arrière = schéma de la 233). Noté dans `docs/CHANTIERS.md`.
- [x] Vérifs locales : app tsc/eslint/1180 tests/build, MCP 728, scraper 2286 (3 échecs préexistants).
  Prelaunch du 03/12 : 0 bloquant (rapport hors dépôt, ignoré par git : copie dans le vault, projet Kairo).
- [x] 6. Relecture (Opus : sessions d'extension fermées par la 234, relevé de notes repris dans le plan,
  redirection /aide/extension), PR #220 (CI · MCP verte), fusionnée le 03/12 (d282c1cc) ; app déployée
  (autodeploy, « Production vérifiée »), kairo-mcp / kairo-apply / kairo-llm-worker redéployés (SUCCESS).
  `kairo-copilot` arrêté (déploiement retiré, watch pattern coupé) ; LaunchAgent déchargé, plist dans
  `~/Library/LaunchAgents/disabled/`.
- [ ] Ben : `copilot-pair` (edge, encore active), suppression définitive de `kairo-copilot`, extension du
  Store, migration 234 (après le 13/12, sur confirmation). Cowork : retirer la ligne `kickstart …
  kairo-copilot-worker` de `~/.cowork-bridge/autodeploy.sh`.
