import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createFakeClient } from "./testing/fake-supabase.js";
import { buildFixtures } from "./testing/fixtures.js";
import { registerTools } from "./tools/index.js";

const TODAY = "2026-01-10";

/**
 * Même câblage que `server.ts`, mais sur une paire de transports en mémoire (pas de stdio, pas
 * de vraie session Supabase) : exerce l'enregistrement MCP réel avec un client du SDK.
 */
async function connectedClient(): Promise<Client> {
  const server = new McpServer({ name: "kairo", version: "0.1.0" });
  registerTools(server, createFakeClient(buildFixtures(TODAY)) as unknown as SupabaseClient);

  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test-client", version: "0.0.0" });
  await Promise.all([client.connect(clientTransport), server.connect(serverTransport)]);
  return client;
}

describe("serveur MCP Kairo (transport stdio en vrai ; in-memory ici pour le test)", () => {
  it("liste les 5 outils de lecture v1", async () => {
    const client = await connectedClient();
    const { tools } = await client.listTools();
    assert.deepEqual(
      tools.map((t) => t.name).sort(),
      ["chercher", "echeances", "meilleures_offres", "offre", "suivi"].sort(),
    );
  });

  it("appelle meilleures_offres de bout en bout et reçoit du texte + du contenu structuré", async () => {
    const client = await connectedClient();
    const result = (await client.callTool({ name: "meilleures_offres", arguments: { limite: 2 } })) as CallToolResult;
    assert.notEqual(result.isError, true);
    const structured = result.structuredContent as { offres: unknown[] };
    assert.ok(Array.isArray(structured.offres));
    assert.ok(structured.offres.length <= 2);
    assert.ok((result.content[0] as { type: "text"; text: string }).text.length > 0);
  });

  it("une offre inconnue renvoie une erreur métier lisible, pas un crash du protocole", async () => {
    const client = await connectedClient();
    const result = (await client.callTool({
      name: "offre",
      arguments: { id: "00000000-0000-4000-8000-000000000000" },
    })) as CallToolResult;
    assert.equal(result.isError, true);
  });

  it("une entrée invalide (type d'offre inconnu) est rejetée avec un message, pas un crash", async () => {
    const client = await connectedClient();
    const result = (await client.callTool({
      name: "meilleures_offres",
      arguments: { type: "licorne" },
    })) as CallToolResult;
    assert.equal(result.isError, true);
  });
});
