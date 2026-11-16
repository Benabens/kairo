/**
 * Règles des annuaires (Claude : claude.com/docs/connectors/building/review-criteria ; ChatGPT :
 * developers.openai.com/apps-sdk/app-submission-guidelines, lus le 16/11) vérifiées sur le registre
 * réel ET sur ce que publie `tools/list` : chaque outil a un titre et des annotations explicites
 * (`readOnlyHint`, `destructiveHint`, `openWorldHint`), un nom ≤ 64 caractères, une description ;
 * le serveur se présente avec un titre, des icônes et un site.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SERVER_INFO } from "../bootstrap.js";
import { discoverRegistry } from "../core/registry.js";
import { connectedClient, testAuth, testEngine } from "../testing/context.js";

type R = Record<string, unknown>;

describe("annuaires Claude et ChatGPT — outils et serveur", () => {
  it("registre : titre, description, nom ≤ 64, les quatre annotations booléennes, lecture jamais destructive", async () => {
    const registry = await discoverRegistry();
    assert.ok(registry.tools.length >= 50);
    for (const t of registry.tools) {
      assert.ok(t.title.trim().length > 0, `${t.name} : title`);
      assert.ok(t.description.trim().length > 20, `${t.name} : description`);
      assert.ok(t.name.length <= 64, t.name);
      for (const k of ["readOnlyHint", "destructiveHint", "idempotentHint", "openWorldHint"] as const) {
        assert.equal(typeof t.annotations[k], "boolean", `${t.name} : ${k}`);
      }
      if (t.annotations.readOnlyHint) assert.equal(t.annotations.destructiveHint, false, `${t.name} : lecture destructive ?`);
    }
  });

  it("tools/list publié : annotations.title + readOnlyHint + destructiveHint sur chaque outil", async () => {
    const client = await connectedClient(await testEngine(), { auth: testAuth() });
    const { tools } = await client.listTools();
    for (const t of tools) {
      const a = (t.annotations ?? {}) as R;
      assert.equal(a.title, t.title, t.name);
      assert.equal(typeof a.readOnlyHint, "boolean", t.name);
      assert.equal(typeof a.destructiveHint, "boolean", t.name);
    }
    const info = client.getServerVersion() as R;
    assert.equal(info.title, "Kairo");
    assert.equal(info.websiteUrl, SERVER_INFO.websiteUrl);
    assert.ok(Array.isArray(info.icons) && (info.icons as R[]).some((i) => i.mimeType === "image/png"));
    await client.close();
  });
});
