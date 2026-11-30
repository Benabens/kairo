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
3. [x] tsc / eslint / tests (1541/1541) / build.
4. [x] PR #205 fusionnée (efdfc1ea), déployée le 29/11 23:10 UTC (`./deploy.sh --skip-env`).
5. [ ] **BLOQUÉ (Ben)** — passage sentinelle suivant (~:20 UTC) : étape `pages` verte + e-mail « Rétabli ».

## Critère de fin
Sentinelle verte en prod après déploiement (ligne `sentinel_run` avec `pages` ok).

## État au 30/11 01:00 UTC — bloqué par Supabase
Depuis ~23:00 UTC le 29/11, Supabase répond **402 `exceed_egress_quota`** à l'auth et à l'API (offre gratuite) :
l'app est hors service pour tous les comptes, la sentinelle ne peut ni se connecter ni écrire `sentinel_run`
(alerte « Panne : Google, Checkout, Wishlist, Historique » partie à 00:20 UTC). Seul Ben peut lever : passer
le projet en Pro (ou attendre la remise à zéro du cycle). Piste d'egress probable, non mesurée : la sauvegarde
de nuit (`pg_dump` de 236 Mo par le pooler, ≈ 7 Go/mois). Après la levée : premier passage horaire (~:20) →
vérifier `pages` vert et l'e-mail « Rétabli ».
