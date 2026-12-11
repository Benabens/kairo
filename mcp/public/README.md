# Fichiers publics du serveur MCP

Logo v9 « maison » à fond plein (aucun coin transparent : le client arrondit lui-même), dessiné par
`scripts/icons.mts` (`npm run icons`, aussi lancé par `npm run openai:package`) : `icon-{48,96,192,512}.png`,
`apple-touch-icon.png` (180), `favicon.ico` (16/32/48), `icon.svg`. `index.html` : page d'accueil qui les
déclare. Servis par `src/transport/http/icons.ts` sur `https://mcp.kairocareer.app/…` et annoncés dans
`serverInfo.icons` (`KAIRO_ICONS`, `src/kairo/ressources.ts`).

Le logo change : reporter ses formes dans `GLYPH` (`scripts/icons.mts`) puis `npm run icons`. Ne pas éditer
les PNG à la main (un test vérifie taille et coins).
