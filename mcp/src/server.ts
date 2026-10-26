#!/usr/bin/env node
/**
 * Point d'entrée stdio (Claude Code / Claude Desktop de Ben : `node --env-file=mcp/.env mcp/dist/server.js`).
 * Même contrat qu'en v1 : variables KAIRO_SUPABASE_*, session de `npm run login`, stdio.
 */
import { openStdioSession } from "./auth/stdio/session.js";
import { createKairoEngine } from "./bootstrap.js";
import { loadEnv } from "./env.js";
import { serveStdio } from "./transport/stdio.js";

async function main(): Promise<void> {
  const env = loadEnv();
  const auth = await openStdioSession(env);
  const engine = await createKairoEngine();
  await serveStdio(engine, auth);
  const r = engine.registry;
  console.error(
    `Kairo MCP (stdio) prêt — ${r.tools.length} outils, ${r.resources.length + r.templates.length} ressources, ${r.prompts.length} prompts, ${r.apps.length} apps.`,
  );
}

main().catch((err) => {
  console.error("[kairo-mcp] erreur au démarrage :", err instanceof Error ? err.message : err);
  process.exit(1);
});
