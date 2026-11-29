# Sentinelle rouge depuis le 27/11 (Entraînement, CSP vers /mcp)

Brief : `~/.cowork-bridge/briefs/kairo-sentinelle-csp-mcp.md`. Branche `fix/csp-mcp`.

## Cause (vérifiée)
- `sentinel_run` + journaux Railway : « Failed to fetch RSC payload for https://app.kairocareer.app/mcp », puis CSP
  `connect-src` refuse `https://kairocareer.app/mcp`.
- `components/training/standing-page.tsx` : `<Link href="/mcp#entrainement">` préchargé ; depuis #199 (ec6ec0ce),
  `/mcp` redirige en 308 vers la landing → la requête RSC part vers un autre domaine.
- Même piège latent sur Aujourd'hui (« Ton profil » › Claude : `<Link href="/aide/claude">`, compte sans Claude).

## Alertes (vérifié)
Aucun bug : alerte « Panne : Parcours abonné : les écrans » le 27/11 12:21 UTC, rappels « Toujours en panne » les
28 et 29/11 06:18 UTC, tous acceptés par Resend et **arrivés** dans la boîte Gmail de Ben, rangés par Gmail dans
l'onglet Notifications (CATEGORY_UPDATES). Action Ben : filtre Gmail `from:ops@kairocareer.app` → catégorie Principale.

## Étapes
1. [x] Liens vers la page MCP = `<a href={MCP_PAGE_URL_FR}>` partout (Entraînement, Aujourd'hui, accueil, Réglages,
   consentement OAuth, Confidentialité, pied légal).
2. [x] Garde-fou `lib/__tests__/mcp-links.test.mts` (attrape le code de main).
3. [ ] tsc / eslint / tests / build ; Playwright Entraînement sans erreur console.
4. [ ] PR, CI, fusion, `./deploy.sh`.
5. [ ] Passage sentinelle suivant (~:20 UTC) : étape `pages` verte + e-mail « Rétabli ».

## Critère de fin
Sentinelle verte en prod après déploiement (ligne `sentinel_run` avec `pages` ok).
