# Icônes du serveur MCP

Copiées de `app/public/logo/` (logo v9 « maison », le même que l'app) : `favicon.ico`,
`favicon.svg` → `icon.svg`, `icon-512.png`. Servies telles quelles par le service HTTP
(`src/transport/http/icons.ts`) à `https://mcp.kairocareer.app/favicon.ico`, `/icon.svg`,
`/icon-512.png`, et annoncées dans `serverInfo.icons` (`src/bootstrap.ts`).

Le logo change dans l'app : recopier les trois fichiers ici (même nom), rien d'autre à toucher.
