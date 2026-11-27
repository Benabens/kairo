/** Une lecture inscrite dans `READS` ne s'appelle plus en action serveur depuis le navigateur : elle
 * passe par `read()` (lib/read.ts). En action, elle vide le cache des écrans comme une écriture
 * (lib/screen-cache.ts) et repasse dans la file d'actions du routeur (DESIGN.md, Motion). `npm test`. */
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";

const SRC = fileURLToPath(new URL("..", new URL("..", import.meta.url)));

function sources(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      if (name !== "__tests__") sources(path, out);
    } else if (/\.tsx?$/.test(name)) out.push(path);
  }
  return out;
}

/** Les fonctions de la liste fermée, telles qu'importées par `read-registry.ts`. */
function registered(): Set<string> {
  const text = readFileSync(join(SRC, "lib/read-registry.ts"), "utf8");
  const body = text.slice(text.indexOf("export const READS"));
  return new Set([...body.matchAll(/^\s+(?:"[^"]+"|[a-z]+): (\w+),$/gm)].map((m) => m[1]));
}

describe("lectures au montage", () => {
  it("la liste fermée est lue", () => {
    assert.ok(registered().size > 40);
  });

  it("aucun fichier du navigateur n'appelle directement une lecture de READS", () => {
    const reads = registered();
    const offenders: string[] = [];
    for (const file of sources(SRC)) {
      const text = readFileSync(file, "utf8");
      const client = /^["']use client["']/.test(text) || file.endsWith(join("lib", "store.tsx")) || file.endsWith(join("reseau", "store.tsx"));
      if (!client) continue;
      for (const m of text.matchAll(/import\s*\{([^}]+)\}\s*from\s*"[^"]*actions[^"]*"/g)) {
        for (const part of m[1].split(",")) {
          const [name, alias] = part.trim().replace(/^type\s+/, "").split(/\s+as\s+/);
          if (!name || !reads.has(name)) continue;
          if (new RegExp(`\\b${alias ?? name}\\(`).test(text)) offenders.push(`${relative(SRC, file)} : ${name}`);
        }
      }
    }
    assert.deepEqual(offenders, []);
  });
});
