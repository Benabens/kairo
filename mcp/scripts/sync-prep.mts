/**
 * Copie le catalogue PUBLIC de la préparation aux entretiens (`app/src/lib/prep/data/*.ts`, relu
 * en PR, jamais en base — migration 143) dans `src/kairo/generated/prep-catalogue.ts`.
 *
 * Le serveur MCP est livré seul (image `mcp/`) : il ne peut pas lire `app/` à l'exécution. La copie
 * est VERSIONNÉE ; `src/kairo/prep.test.mts` échoue si elle diffère de la source de l'app (même
 * principe que les vues `src/apps/generated/`).
 *
 *   npm run sync:prep
 */
import { execFileSync } from "node:child_process";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const MCP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const APP_PREP_DATA = path.resolve(MCP, "..", "app", "src", "lib", "prep", "data");
const OUT = path.join(MCP, "src", "kairo", "generated", "prep-catalogue.ts");

/** Le catalogue tel que l'app l'assemble (`prep/catalog.ts` : `{ categories, companies, exercises }`). */
export async function readAppCatalogue(dir = APP_PREP_DATA): Promise<unknown> {
  const load = (f: string) => import(pathToFileURL(path.join(dir, f)).href);
  const [{ CATEGORIES }, { COMPANIES }, { EXERCISES }] = await Promise.all([load("categories.ts"), load("companies.ts"), load("exercises.ts")]);
  // Aller-retour JSON : retire les `undefined` (citations absentes), comme la copie versionnée.
  return JSON.parse(JSON.stringify({ categories: CATEGORIES, companies: COMPANIES, exercises: EXERCISES }));
}

async function main(): Promise<void> {
  const catalogue = await readAppCatalogue();
  const body = [
    "// Généré par `npm run sync:prep` depuis app/src/lib/prep/data/ (catalogue public, migration 143). Ne pas éditer.",
    'import type { PrepCatalogue } from "../prep.js";',
    "",
    `export const PREP_CATALOGUE: PrepCatalogue = ${JSON.stringify(catalogue, null, 2)};`,
    "",
  ].join("\n");
  await writeFile(OUT, body);
  execFileSync(path.join(MCP, "node_modules", ".bin", "biome"), ["format", "--write", OUT], { cwd: MCP, stdio: "ignore" });
  process.stderr.write(`prep-catalogue ${(Buffer.byteLength(body) / 1024).toFixed(1)} Ko\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((err) => {
    console.error(err);
    process.exitCode = 1;
  });
}
