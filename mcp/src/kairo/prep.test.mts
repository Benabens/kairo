/**
 * Témoin de la copie du catalogue de préparation (`generated/prep-catalogue.ts`) : identique à la
 * source de l'app (`app/src/lib/prep/data/`), sinon `npm run sync:prep`. Hors du monorepo (image
 * `mcp/` seule), la source est absente : le test le dit et passe.
 */
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { PREP_CATALOGUE } from "./generated/prep-catalogue.js";
import { resolvePrepCompany } from "./prep.js";

const MCP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const APP_DATA = path.resolve(MCP, "..", "app", "src", "lib", "prep", "data");

describe("catalogue de préparation (copie versionnée)", () => {
  it("identique à app/src/lib/prep/data (sinon : npm run sync:prep)", {
    skip: !existsSync(APP_DATA) && "source de l'app absente",
  }, async () => {
    const script = pathToFileURL(path.join(MCP, "scripts", "sync-prep.mts")).href;
    const { readAppCatalogue } = (await import(script)) as { readAppCatalogue: () => Promise<unknown> };
    assert.deepEqual(JSON.parse(JSON.stringify(PREP_CATALOGUE)), await readAppCatalogue(), "generated/prep-catalogue.ts est périmé");
  });

  it("règle de l'app : un tour non officiel ne porte aucun fait officiel ; un fait officiel a une source officielle", () => {
    for (const c of PREP_CATALOGUE.companies) {
      for (const r of c.rounds) {
        if (r.reliability === "candidates")
          assert.ok(
            r.facts.every((f) => f.reliability === "candidates"),
            `${c.key}:${r.slug}`,
          );
        for (const f of r.facts.filter((x) => x.reliability === "official")) {
          assert.ok(
            f.sources.some((s) => s.kind === "official"),
            `${c.key}:${r.slug} : ${f.text}`,
          );
        }
      }
    }
  });

  it("entreprise par nom ou alias déclaré, jamais par ressemblance ; membre sans fiche → sa catégorie", () => {
    assert.equal(resolvePrepCompany("MLP")?.key, "millennium");
    assert.equal(resolvePrepCompany("Millen"), null);
    const member = PREP_CATALOGUE.categories.flatMap((g) => g.members).find((m) => !PREP_CATALOGUE.companies.some((c) => c.key === m.key));
    if (member) {
      const hit = resolvePrepCompany(member.name);
      assert.equal(hit?.sheet, null);
      assert.ok(hit?.category);
    }
  });
});
