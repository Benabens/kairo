/**
 * Câblage des vues MCP Apps dans le moteur, dans les deux ères : extension publiée, outils liés
 * (`_meta.ui.resourceUri` + alias `ui/resourceUri`), ressources `ui://` listées et lues en
 * `text/html;profile=mcp-app`, CSP vide, cache du HTML (moderne), et outil inchangé sans hôte.
 */
import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import { appToolMeta, VIEW_CACHE } from "../../apps/define.js";
import { MCP_APP_MIME } from "../../core/capability.js";
import type { Engine } from "../../core/engine.js";
import { EXTENSIONS } from "../../core/protocol.js";
import { connectedClient, envelope, modernMeta, testEngine } from "../../testing/context.js";

type Json = Record<string, unknown>;

const LINKS: Record<string, string> = {
  meilleures_offres: "ui://kairo/offres",
  chercher: "ui://kairo/offres",
  echeances: "ui://kairo/echeances",
  offre: "ui://kairo/offre",
  suivi: "ui://kairo/pipeline",
  entretiens: "ui://kairo/entretiens",
};
const APPS = [...new Set(Object.values(LINKS))].sort();

let engine: Engine;
before(async () => {
  engine = await testEngine();
});

describe("vues MCP Apps — registre", () => {
  it("cinq vues découvertes, chacune liée à ses outils", () => {
    assert.deepEqual(
      engine.registry.apps.map((a) => a.uri),
      APPS,
    );
    for (const [tool, uri] of Object.entries(LINKS)) {
      assert.deepEqual(engine.registry.tool(tool)?.meta, appToolMeta(uri), tool);
    }
  });

  it("extension `io.modelcontextprotocol/ui` publiée avec son type MIME", () => {
    const ext = (engine.capabilities().extensions as Json)[EXTENSIONS.ui];
    assert.deepEqual(ext, { mimeTypes: [MCP_APP_MIME] });
  });
});

describe("vues MCP Apps — legacy (2025-11-25, client du SDK)", () => {
  it("initialize annonce l'extension ; tools/list porte les deux clés de liaison", async () => {
    const client = await connectedClient(engine, { capabilities: { extensions: { [EXTENSIONS.ui]: { mimeTypes: [MCP_APP_MIME] } } } });
    const caps = client.getServerCapabilities() as Json;
    assert.deepEqual((caps.extensions as Json)[EXTENSIONS.ui], { mimeTypes: [MCP_APP_MIME] });
    const { tools } = await client.listTools();
    for (const [name, uri] of Object.entries(LINKS)) {
      const meta = tools.find((t) => t.name === name)?._meta as Json;
      assert.deepEqual(meta.ui, { resourceUri: uri, visibility: ["model", "app"] }, name);
      assert.equal(meta["ui/resourceUri"], uri, name);
      assert.equal(meta["openai/outputTemplate"], uri, `${name} : alias ChatGPT`);
    }
    await client.close();
  });

  it("resources/list et resources/read servent chaque vue en HTML MCP App, CSP vide, sans bordure d'hôte", async () => {
    const client = await connectedClient(engine);
    const { resources } = await client.listResources();
    for (const uri of APPS) {
      const listed = resources.find((r) => r.uri === uri);
      assert.equal(listed?.mimeType, MCP_APP_MIME, uri);
      const read = await client.readResource({ uri });
      const [c] = read.contents as Json[];
      assert.equal(c.uri, uri);
      assert.equal(c.mimeType, MCP_APP_MIME);
      assert.match(String(c.text), /^<!doctype html>\n<html lang="fr"/);
      // Spécification MCP Apps (`ui`) + les clés que lit ChatGPT (docs/annuaire-chatgpt.md § 8).
      const meta = c._meta as Json;
      assert.deepEqual(meta.ui, { csp: { connectDomains: [], resourceDomains: [] }, prefersBorder: false });
      assert.equal(meta["openai/widgetDomain"], "https://mcp.kairocareer.app");
      assert.deepEqual(meta["openai/widgetCSP"], {
        connect_domains: [],
        resource_domains: [],
        redirect_domains: ["https://app.kairocareer.app"],
      });
      assert.equal(meta["openai/widgetPrefersBorder"], false);
      assert.equal(typeof meta["openai/widgetDescription"], "string");
    }
    await client.close();
  });

  it("sans hôte compatible, l'outil rend toujours son texte et son structuredContent", async () => {
    const client = await connectedClient(engine);
    const r = (await client.callTool({ name: "suivi", arguments: {} })) as Json;
    assert.equal(r.isError, undefined);
    assert.match((r.content as { text: string }[])[0].text, /Acme Corp — Backend Engineer/);
    assert.ok(Array.isArray((r.structuredContent as Json).candidatures));
    await client.close();
  });
});

describe("vues MCP Apps — moderne (2026-07-28)", () => {
  it("server/discover annonce l'extension", async () => {
    const r = await engine.handle(envelope("server/discover", { _meta: modernMeta() }, { auth: null }));
    assert.deepEqual(((r.capabilities as Json).extensions as Json)[EXTENSIONS.ui], { mimeTypes: [MCP_APP_MIME] });
  });

  it("resources/read : HTML sans donnée du compte → cache public d'une heure", async () => {
    for (const uri of APPS) {
      const r = await engine.handle(envelope("resources/read", { uri, _meta: modernMeta() }));
      assert.equal(r.resultType, "complete");
      assert.equal(r.ttlMs, VIEW_CACHE.ttlMs);
      assert.equal(r.cacheScope, "public");
      assert.equal(((r.contents as Json[])[0] as Json).mimeType, MCP_APP_MIME);
    }
  });

  it("tools/list moderne garde la liaison", async () => {
    const r = await engine.handle(envelope("tools/list", { _meta: modernMeta() }));
    const offre = (r.tools as Json[]).find((t) => t.name === "offre") as Json;
    assert.deepEqual(offre._meta, appToolMeta("ui://kairo/offre"));
  });
});
