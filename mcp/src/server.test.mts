import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { connectedClient, fakeDb, testAuth, testEngine } from "./testing/context.js";

const TODAY = "2026-01-10";
const V1_READ_TOOLS = ["chercher", "echeances", "meilleures_offres", "offre", "suivi"];
const OPEN_WORLD_TOOLS = ["ajouter_veille", "modifier_veille", "preparer_candidature"];

/**
 * Même câblage que `server.ts` (registre découvert, moteur, pont SDK), sur une paire de transports
 * en mémoire au lieu de stdio, avec un vrai `Client` du SDK : poignée de main legacy comprise.
 */
async function client(): Promise<Client> {
  return connectedClient(await testEngine(), { auth: testAuth(fakeDb(TODAY)) });
}

describe("serveur MCP Kairo (transport stdio en vrai ; in-memory ici pour le test)", () => {
  it("liste les 5 outils de lecture v1", async () => {
    const { tools } = await (await client()).listTools();
    for (const v1 of V1_READ_TOOLS)
      assert.ok(
        tools.some((t) => t.name === v1),
        v1,
      );
  });

  it("appelle meilleures_offres de bout en bout et reçoit du texte + du contenu structuré", async () => {
    const result = (await (await client()).callTool({ name: "meilleures_offres", arguments: { limite: 2 } })) as CallToolResult;
    assert.notEqual(result.isError, true);
    const structured = result.structuredContent as { offres: unknown[] };
    assert.ok(Array.isArray(structured.offres));
    assert.ok(structured.offres.length <= 2);
    assert.ok((result.content[0] as { type: "text"; text: string }).text.length > 0);
  });

  it("une offre inconnue renvoie une erreur métier lisible, pas un crash du protocole", async () => {
    const result = (await (
      await client()
    ).callTool({
      name: "offre",
      arguments: { id: "00000000-0000-4000-8000-000000000000" },
    })) as CallToolResult;
    assert.equal(result.isError, true);
  });

  it("une entrée invalide (type d'offre inconnu) est rejetée avec un message, pas un crash", async () => {
    const result = (await (
      await client()
    ).callTool({
      name: "meilleures_offres",
      arguments: { type: "licorne" },
    })) as CallToolResult;
    assert.equal(result.isError, true);
  });

  it("publie les annotations, un titre FR et des schémas JSON 2020-12 (le client du SDK les accepte)", async () => {
    const { tools } = await (await client()).listTools();
    for (const t of tools) {
      // Outils v1 : lecture seule. Outils d'écriture (module B) : annotations explicites, testées dans leurs fichiers.
      if (V1_READ_TOOLS.includes(t.name)) assert.equal(t.annotations?.readOnlyHint, true, t.name);
      else assert.equal(typeof t.annotations?.readOnlyHint, "boolean", t.name);
      // Monde fermé (le compte Kairo) sauf ceux qui lisent un site tiers : le formulaire de l'employeur
      // (preparer_candidature), l'image d'une fiche de veille (`image_url`).
      assert.equal(t.annotations?.openWorldHint, OPEN_WORLD_TOOLS.includes(t.name), t.name);
      assert.ok(t.title, t.name);
      assert.equal((t.inputSchema as { $schema?: string }).$schema, "https://json-schema.org/draft/2020-12/schema");
      assert.ok(t.outputSchema, t.name);
    }
  });

  it("les outils renommés pour l'annuaire d'OpenAI (08/12) : nouveau nom listé, ancien accepté en tools/call sans être listé", async () => {
    const renamed = {
      activites_hors_candidatures: "leviers",
      annuler_corrections_cv: "annuler_crible",
      appliquer_corrections_cv: "appliquer_crible",
      offres_apres_refus: "recandidater",
    };
    const c = await client();
    const names = (await c.listTools()).tools.map((t) => t.name);
    for (const [now, before] of Object.entries(renamed)) {
      assert.ok(names.includes(now), now);
      assert.ok(!names.includes(before), before);
    }
    // Appel par l'ancien nom : même outil, même résultat que par le nouveau (pas « Outil inconnu »).
    const byOld = (await c.callTool({ name: "recandidater", arguments: {} })) as CallToolResult;
    const byNew = (await c.callTool({ name: "offres_apres_refus", arguments: {} })) as CallToolResult;
    assert.notEqual(byOld.isError, true);
    assert.deepEqual(byOld.structuredContent, byNew.structuredContent);
  });

  it("le client du SDK valide structuredContent contre l'outputSchema publié, sans erreur", async () => {
    const c = await client();
    await c.listTools(); // le client met en cache les outputSchema et valide ensuite chaque appel
    for (const [name, args] of [
      ["meilleures_offres", {}],
      ["echeances", { jours: 365 }],
      ["suivi", {}],
      ["chercher", { texte: "acme" }],
    ] as const) {
      const r = (await c.callTool({ name, arguments: args })) as CallToolResult;
      assert.notEqual(r.isError, true, name);
    }
  });
});
