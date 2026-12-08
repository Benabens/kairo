/**
 * Règles de l'annuaire d'apps ChatGPT (developers.openai.com/plugins, lues le 24/11) sur ce que publie
 * le serveur : chaque outil a ses trois annotations JUSTIFIÉES du bon côté (`justifications.ts`), et rien
 * de ce que lit le modèle ou la personne (descriptions, titres, instructions, prompts, vues, refus du
 * paywall) ne parle de prix, d'offre commerciale ou d'abonnement.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { NO_ACCESS_MESSAGE } from "../core/errors.js";
import { discoverRegistry } from "../core/registry.js";
import { connectedClient, testAuth, testEngine } from "../testing/context.js";
import { SUBSCRIPTION_MESSAGE } from "../transport/http/gate.js";
import { ADDITIVE_WRITES, DESTRUCTIVE_WRITES, justify, OPEN_WORLD } from "./justifications.js";
import { MONEY, manifestProblems, type PluginManifest } from "./manifest.js";

const PACKAGE = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "openai", "package");

describe("annuaire ChatGPT — paquet openai/package", () => {
  it("plugin.json : limites du dépôt, URLs https, ni prix ni « MCP » dans le nom", () => {
    const manifest = JSON.parse(readFileSync(join(PACKAGE, "plugin.json"), "utf8")) as PluginManifest;
    assert.deepEqual(manifestProblems(manifest), []);
  });

  it("mcp.json : un seul serveur, l'URL publique en https, OAuth par enregistrement dynamique, aucun secret", () => {
    const text = readFileSync(join(PACKAGE, "mcp.json"), "utf8");
    const servers = (JSON.parse(text) as { mcpServers: Record<string, { type: string; url: string }> }).mcpServers;
    assert.deepEqual(Object.keys(servers), ["kairo"]);
    assert.equal(servers.kairo.type, "streamable-http");
    assert.equal(servers.kairo.url, "https://mcp.kairocareer.app/mcp");
    assert.match(text, /"mode": "dcr"/);
    // Exigés par le portail même quand le serveur publie ses métadonnées (rejet du dépôt sinon, 08/12).
    for (const k of ["authorizationUrl", "tokenUrl", "registrationUrl"])
      assert.match(text, new RegExp(`"${k}": "https://[^"]+/auth/v1/oauth/`));
    assert.doesNotMatch(text, /secret|password|eyJ|sb_/i);
  });

  it("icônes : PNG carrés entre 48 et 4096 px, sous 5 Mio", () => {
    for (const name of ["logo.png", "composer-icon.png"]) {
      const png = readFileSync(join(PACKAGE, "assets", name));
      assert.equal(png.subarray(1, 4).toString("ascii"), "PNG", name);
      const [w, h] = [png.readUInt32BE(16), png.readUInt32BE(20)];
      assert.ok(w === h && w >= 48 && w <= 4096, `${name} ${w}×${h}`);
      assert.ok(png.length < 5 * 1024 * 1024, name);
    }
  });
});

describe("annuaire ChatGPT — annotations justifiées", () => {
  it("chaque outil : trois justifications, écritures rangées du côté de leur destructiveHint", async () => {
    const registry = await discoverRegistry();
    for (const t of registry.tools) {
      const j = justify(t);
      for (const k of ["readOnlyHint", "destructiveHint", "openWorldHint"] as const) {
        assert.ok(j[k].length > 20 && j[k].length <= 300, `${t.name} : ${k}`);
      }
    }
  });

  it("aucune justification orpheline (outil renommé ou retiré)", async () => {
    const byName = new Map((await discoverRegistry()).tools.map((t) => [t.name, t]));
    for (const name of Object.keys(ADDITIVE_WRITES)) assert.equal(byName.get(name)?.annotations.destructiveHint, false, name);
    for (const name of Object.keys(DESTRUCTIVE_WRITES)) assert.equal(byName.get(name)?.annotations.destructiveHint, true, name);
    for (const name of Object.keys(OPEN_WORLD)) assert.equal(byName.get(name)?.annotations.openWorldHint, true, name);
  });

  it("suppression, retrait, annulation, remplacement = destructif (« annulable » ne suffit pas)", async () => {
    for (const t of (await discoverRegistry()).tools) {
      if (/^(retirer|annuler|detacher|ecarter|modifier|mettre_a_jour|changer)_|^annuler$/.test(t.name)) {
        assert.equal(t.annotations.destructiveHint, true, t.name);
      }
    }
  });
});

describe("annuaire ChatGPT — ni prix ni abonnement", () => {
  it("refus d'un compte sans accès : neutre", () => {
    assert.equal(SUBSCRIPTION_MESSAGE, NO_ACCESS_MESSAGE);
    assert.doesNotMatch(NO_ACCESS_MESSAGE, MONEY);
  });

  it("outils, instructions, ressources, prompts et vues publiés", async () => {
    const client = await connectedClient(await testEngine(), { auth: testAuth() });
    const texts: [string, string][] = [["instructions", client.getInstructions() ?? ""]];
    for (const t of (await client.listTools()).tools) {
      texts.push([`outil ${t.name}`, JSON.stringify([t.title, t.description, t.inputSchema, t.outputSchema])]);
    }
    const { resources } = await client.listResources();
    for (const r of resources) texts.push([`ressource ${r.uri}`, JSON.stringify([r.title, r.description])]);
    for (const t of (await client.listResourceTemplates()).resourceTemplates) {
      texts.push([`gabarit ${t.uriTemplate}`, JSON.stringify([t.title, t.description])]);
    }
    for (const p of (await client.listPrompts()).prompts) texts.push([`prompt ${p.name}`, JSON.stringify(p)]);
    const views = resources.filter((r) => r.uri.startsWith("ui://"));
    assert.ok(views.length >= 5);
    for (const v of views) {
      const { contents } = await client.readResource({ uri: v.uri });
      const c = contents[0] as { text: string; _meta?: Record<string, unknown> };
      texts.push([`vue ${v.uri}`, c.text]);
      // Domaine dédié et CSP fermée, liens limités à l'app (exigences des vues ChatGPT).
      assert.equal(c._meta?.["openai/widgetDomain"], "https://mcp.kairocareer.app", v.uri);
      assert.deepEqual(
        c._meta?.["openai/widgetCSP"],
        { connect_domains: [], resource_domains: [], redirect_domains: ["https://app.kairocareer.app"] },
        v.uri,
      );
      assert.deepEqual((c._meta?.ui as { csp?: unknown })?.csp, { connectDomains: [], resourceDomains: [] }, v.uri);
    }
    for (const [where, text] of texts) assert.doesNotMatch(text, MONEY, where);
    await client.close();
  });
});
