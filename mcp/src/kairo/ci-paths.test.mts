/**
 * Témoin du filtre de chemins de ci-mcp pour TOUTES les copies de l'app (`scripts/sync-*.mts`) :
 * chaque fichier de l'app qu'un regroupement contient doit lancer ci-mcp quand il change. Sinon une
 * PR qui ne touche que ce fichier passe sans CI · MCP, main garde une copie périmée, et c'est la PR
 * MCP suivante, sans rapport, qui tombe sur « generated/… est périmé ». Les scripts sont lus tous :
 * un nouveau `sync-*.mts` qui exporte une fonction `…Inputs` est couvert sans toucher à ce test.
 */
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const MCP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const absent = !existsSync(path.resolve(MCP, "..", "app", "src", "lib")) && "source de l'app absente";

describe("ci-mcp — filtre de chemins des copies de l'app", () => {
  it("chaque fichier de l'app regroupé par un sync:* lance ci-mcp", { skip: absent }, async () => {
    const scripts = readdirSync(path.join(MCP, "scripts")).filter((f) => /^sync-.+\.mts$/.test(f));
    const inputs = new Set<string>();
    const sources: string[] = [];
    for (const f of scripts) {
      const mod = (await import(pathToFileURL(path.join(MCP, "scripts", f)).href)) as Record<string, unknown>;
      for (const [name, fn] of Object.entries(mod)) {
        if (!name.endsWith("Inputs") || typeof fn !== "function") continue;
        sources.push(`${f}:${name}`);
        for (const input of await (fn as () => Promise<string[]>)()) inputs.add(input);
      }
    }
    // sync-prep lit un dossier de données, sans regroupement : il n'a pas de fonction `…Inputs`.
    assert.ok(sources.length >= 6, sources.join(", "));
    for (const f of ["app/src/lib/apply-standing.ts", "app/src/lib/reseau/phone.ts", "app/src/lib/interviews/link.ts"]) {
      assert.ok(inputs.has(f), f);
    }
    const workflow = readFileSync(path.resolve(MCP, "..", ".github", "workflows", "ci-mcp.yml"), "utf8");
    const patterns = [...workflow.matchAll(/^\s*-\s*"(app\/[^"]+)"/gm)].map((m) => m[1]);
    const covered = (f: string) => patterns.some((p) => (p.endsWith("/**") ? f.startsWith(p.slice(0, -2)) : f === p));
    assert.deepEqual([...inputs].filter((f) => !covered(f)).sort(), [], "ajoute ces fichiers aux `paths` de .github/workflows/ci-mcp.yml");
  });
});
