# Chantier mcp-logo — icône du connecteur propre partout (11/12)

Objectif : plus aucun coin blanc autour du logo Kairo dans claude.ai, ChatGPT et l'annuaire.

## Constat (vérifié le 11/12)
- Tout ce qui est servi a des coins transparents (carré arrondi `rx=22`) : `mcp.kairocareer.app/{favicon.ico,icon.svg,icon-512.png}`,
  paquet OpenAI `logo.png` / `composer-icon.png`, PWA de l'app `icon-192/512.png`. Un client qui pose l'image sur du blanc
  (ou l'aplatit) montre des coins blancs.
- `serverInfo.icons` des ressources / prompts (`KAIRO_ICONS`) pointait vers `app…/logo/kairo-mark.svg` (`currentColor` + masque) :
  en `<img>`, carré noir à trous transparents.
- Service de favicons de Google : `mcp.kairocareer.app` → 404 (pas de page d'accueil), `kairocareer.app` → le `mark.svg`
  de la landing aplati sur du blanc = exactement la capture de Ben (carré noir, trois points et coins blancs).

## Étapes
1. Générateur unique `mcp/scripts/icons.mts` (fond plein bord à bord, RGB sans alpha) → `mcp/public/` (48, 96, 192, 512,
   180 apple, favicon.ico 16/32/48, icon.svg), paquet OpenAI (1024, 256), PWA de l'app (192, 512). ✅
2. Service HTTP : nouvelles routes, cache court (1 h), page d'accueil HTML minimale avec `<link rel="icon">`. ✅
3. `serverInfo.icons` et `KAIRO_ICONS` : PNG 48/96/192/512 + SVG, `sizes` / `mimeType` exacts. ✅
4. Tests : servi en 200, PNG carré de la taille annoncée, 4 coins opaques et sombres (fichiers et HTTP). ✅
5. `npm run openai:package`, PR #250 (sans fusion), CI · MCP verte le 11/12. ✅

## Critère de fin
`npm run verify` (mcp) vert, tests app touchés verts, PR ouverte avec la liste des URL et ce qui reste à Cowork
(déployer kairo-mcp, réimporter le paquet OpenAI, favicon de la landing, `./deploy.sh` de l'app).

## Hors de ce dépôt (à Cowork)
- Landing (`kairocareer.app`, source `mockups/codex-v2/hero-directions/` de la branche `landing-polish`) : son favicon est
  `/assets/mark.svg` (`currentColor`). Lui donner un favicon dédié plein (`/favicon.ico` + PNG 192 de `mcp/public/`).
