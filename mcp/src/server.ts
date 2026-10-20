#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { loadEnv } from "./env.js";
import { createUserClient } from "./supabase-client.js";
import { registerTools } from "./tools/index.js";

async function main(): Promise<void> {
  const env = loadEnv();
  const sb = await createUserClient(env);

  const server = new McpServer({ name: "kairo", version: "0.1.0" });
  registerTools(server, sb);

  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("Kairo MCP (stdio) prêt — 5 outils de lecture enregistrés.");
}

main().catch((err) => {
  console.error("[kairo-mcp] erreur au démarrage :", err instanceof Error ? err.message : err);
  process.exit(1);
});
