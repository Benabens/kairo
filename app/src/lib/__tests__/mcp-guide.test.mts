/**
 * Page /mcp (lib/mcp/guide.ts) : liens d'installation décodables, Markdown complet (même contenu
 * que la page), fiche du serveur conforme au schéma SEP-2127 (champs requis), llms.txt, et aucune
 * adresse technique Vercel.
 */
import { strict as assert } from "node:assert";
import { describe, it } from "node:test";

const g = await import("../mcp/guide.ts");

describe("page /mcp", () => {
  it("lien Cursor : config = base64 du JSON { url }", () => {
    const u = new URL(g.cursorInstallLink());
    assert.equal(u.protocol, "cursor:");
    assert.equal(u.searchParams.get("name"), "kairo");
    assert.deepEqual(JSON.parse(atob(u.searchParams.get("config") ?? "")), { url: g.MCP_URL });
  });
  it("lien VS Code : JSON encodé dans l'adresse, transport http", () => {
    const link = g.vscodeInstallLink();
    assert.ok(link.startsWith("vscode:mcp/install?"));
    assert.deepEqual(JSON.parse(decodeURIComponent(link.slice("vscode:mcp/install?".length))), { name: "kairo", type: "http", url: g.MCP_URL });
  });
  it("chaque client a des étapes, une ancre unique et une doc en https", () => {
    const ids = g.MCP_CLIENTS.map((c) => c.id);
    assert.equal(new Set(ids).size, ids.length);
    for (const id of ["claude", "chatgpt", "claude-code", "cursor", "vscode", "codex", "gemini", "windsurf", "autre"]) assert.ok(ids.includes(id), id);
    for (const c of g.MCP_CLIENTS) {
      assert.ok(c.steps.length > 0, c.id);
      assert.match(c.doc, /^https:\/\//, c.id);
    }
  });
  it("le Markdown porte l'adresse, le prompt, chaque client, chaque outil et les garde-fous", () => {
    const md = g.mcpMarkdown();
    assert.ok(md.includes(g.MCP_URL));
    assert.ok(md.includes(g.MCP_ASSISTANT_PROMPT));
    for (const c of g.MCP_CLIENTS) assert.ok(md.includes(`### ${c.name}`), c.name);
    for (const t of [...g.MCP_READ_TOOLS, ...g.MCP_WRITE_TOOLS]) assert.ok(md.includes(`\`${t.name}\``), t.name);
    for (const t of g.MCP_CANNOT) assert.ok(md.includes(t), t);
    assert.ok(md.includes(`${g.APP_ORIGIN}/reglages#applications`), "liens internes rendus en absolu");
    assert.doesNotMatch(md, /\]\(\//, "aucun lien relatif");
  });
  it("le prompt suffit à un assistant : adresse, transport, OAuth, vérification", () => {
    const p = g.MCP_ASSISTANT_PROMPT;
    for (const s of [g.MCP_URL, "Streamable HTTP", "OAuth", "meilleures_offres", "annuler", `${g.APP_ORIGIN}/mcp.md`]) assert.ok(p.includes(s), s);
  });
  it("fiche du serveur : champs requis du schéma SEP-2127, transport distant", () => {
    const card = g.mcpServerCard();
    assert.equal(card.$schema, "https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json");
    for (const k of ["name", "version", "description"] as const) assert.ok(typeof card[k] === "string" && card[k].length > 0, k);
    assert.deepEqual(card.remotes, [{ type: "streamable-http", url: g.MCP_URL }]);
  });
  it("llms.txt : titre, résumé, lien vers le guide Markdown", () => {
    const t = g.llmsTxt();
    assert.match(t, /^# Kairo\n\n> /);
    assert.ok(t.includes(`${g.APP_ORIGIN}/mcp.md`));
  });
  it("jamais une adresse technique (vercel.app)", () => {
    assert.doesNotMatch(g.mcpMarkdown() + g.llmsTxt() + JSON.stringify(g.mcpServerCard()), /vercel\.app/);
  });
});
