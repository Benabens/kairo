/**
 * Liste des outils de la page /mcp (lib/mcp/generated/tools.ts) : identique au registre du serveur
 * MCP public, sinon `npm run sync:mcp-tools`. Sans `mcp/node_modules` (app seule, image de build),
 * la comparaison est sautée ; la forme de la copie est toujours vérifiée.
 */
import { strict as assert } from "node:assert";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const SCRIPT = pathToFileURL(path.join(APP, "scripts", "sync-mcp-tools.mts")).href;
const { MCP_SNAPSHOT } = await import("../mcp/generated/tools.ts");

describe("outils du serveur MCP sur /mcp", () => {
  it("la copie a une forme saine : noms uniques, titres, lecture et écriture", () => {
    const names = MCP_SNAPSHOT.tools.map((t: { name: string }) => t.name);
    assert.equal(new Set(names).size, names.length);
    assert.ok(MCP_SNAPSHOT.tools.length >= 10);
    assert.ok(MCP_SNAPSHOT.tools.some((t: { write: boolean }) => t.write));
    assert.ok(MCP_SNAPSHOT.tools.some((t: { write: boolean }) => !t.write));
    for (const t of MCP_SNAPSHOT.tools) assert.match(t.name, /^[a-z][a-z0-9_]{0,63}$/);
    assert.ok(names.includes("annuler"), "l'outil annuler est annoncé sur la page");
  });

  it("identique au registre de mcp/ (sinon : npm run sync:mcp-tools)", {
    skip: existsSync(path.join(APP, "..", "mcp", "node_modules")) ? false : "mcp/node_modules absent",
  }, async () => {
    const { readMcpTools, renderSnapshot, OUT } = await import(SCRIPT);
    assert.equal(await readFile(OUT, "utf8"), renderSnapshot(await readMcpTools()));
  });
});
