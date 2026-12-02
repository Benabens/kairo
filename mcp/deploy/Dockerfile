# Serveur MCP Kairo en HTTP — service Railway « kairo-mcp » (projet `kairo` EXISTANT,
# 048a0378-…, EU West ; à côté de kairo-llm-worker, kairo-apply ; kairo-copilot arrêté le 02/12/2026).
# Contexte de build = le dossier `mcp/` (répertoire racine du service sur Railway), config
# `mcp/deploy/railway.json`. Mise en service : mcp/docs/mise-en-service.md (Cowork).
#
# Aucun secret dans l'image : KAIRO_SUPABASE_URL, KAIRO_SUPABASE_ANON_KEY (clé publique, jamais
# service_role — le serveur refuse de démarrer sinon), KAIRO_MCP_STATE_KEY, KAIRO_MCP_DB_PROOF
# (preuve du serveur pour la base, S3 — mcp/docs/s3.md), KAIRO_MCP_PUBLIC_URL sont des variables
# du service.

FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
# --include=dev explicite : un NODE_ENV=production hérité purgerait typescript.
RUN npm ci --include=dev --no-audit --no-fund
COPY tsconfig.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev --no-audit --no-fund

FROM node:22-alpine
ENV NODE_ENV=production \
    PORT=8080 \
    KAIRO_MCP_HOST=::
WORKDIR /app
COPY --from=build --chown=node:node /app/package.json ./package.json
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
# Logo servi par /favicon.ico, /icon.svg, /icon-512.png (src/transport/http/icons.ts).
COPY --chown=node:node public ./public
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s CMD wget -qO- "http://127.0.0.1:${PORT}/healthz" >/dev/null || exit 1
# Forme exec : node est le processus 1 et reçoit lui-même le SIGTERM de Railway (arrêt propre,
# sessions legacy fermées, 10 s au plus).
CMD ["node", "dist/http-server.js"]
