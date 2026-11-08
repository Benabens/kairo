/**
 * Copie la règle du rattachement d'un entretien à une candidature — le code de l'APP, pas une
 * réécriture : `app/src/lib/interviews/link.ts` (`planLink`, celle de `store.noteInterview`) et ce
 * qu'elle utilise (`step-plan.ts`, `timeline.ts`, `dossier.ts`, `agenda/…`), regroupés par esbuild
 * dans `src/kairo/generated/link-plan.ts`, plus la ligne d'échéance de l'app (`agenda/echeance.ts`
 * `toRow`).
 *
 * Le serveur MCP est livré seul (image `mcp/`) : il ne peut pas lire `app/` à l'exécution. La copie
 * est VERSIONNÉE et porte l'empreinte du regroupement ; `src/kairo/rattachement.test.mts` échoue si
 * le code de l'app a changé sans `npm run sync:link` (même principe que `sync:prep`).
 *
 *   npm run sync:link
 */
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const MCP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const APP_LIB = path.resolve(MCP, "..", "app", "src", "lib");
export const LINK_PLAN_OUT = path.join(MCP, "src", "kairo", "generated", "link-plan.ts");

/** Ce que le MCP prend à l'app, rien de plus (esbuild ne garde que ce qui est atteint). */
const ENTRY = [
  'export { planLink, stepOfKind } from "./interviews/link";',
  'export { planTestDone, testIsBehind, testDoneSummary, TEST_DONE_STEP } from "./interviews/outcome";',
  'export { STEP_LABELS } from "./timeline";',
  'export { planStep } from "./step-plan";',
  'export { toRow as echeanceRow } from "./agenda/echeance";',
].join("\n");

/** Le regroupement tel qu'esbuild le rend (déterministe pour une même source et un même esbuild). */
export async function bundleLinkPlan(lib = APP_LIB): Promise<string> {
  const out = await build({
    stdin: { contents: ENTRY, resolveDir: lib, loader: "ts", sourcefile: "mcp-link-entry.ts" },
    // Les commentaires de chemin du regroupement dépendent du dossier de travail : figé, pour l'empreinte.
    absWorkingDir: MCP,
    bundle: true,
    format: "esm",
    platform: "neutral",
    target: "es2022",
    minify: false,
    legalComments: "none",
    charset: "utf8",
    write: false,
    logLevel: "silent",
  });
  return out.outputFiles[0].text;
}

/** Les fichiers de l'app que le regroupement contient (chemins depuis la racine du dépôt). */
export async function linkPlanInputs(lib = APP_LIB): Promise<string[]> {
  const out = await build({
    stdin: { contents: ENTRY, resolveDir: lib, loader: "ts", sourcefile: "mcp-link-entry.ts" },
    absWorkingDir: MCP,
    bundle: true,
    format: "esm",
    platform: "neutral",
    write: false,
    metafile: true,
    logLevel: "silent",
  });
  const root = path.resolve(MCP, "..");
  return Object.keys(out.metafile.inputs)
    .filter((f) => !f.includes("mcp-link-entry"))
    .map((f) => path.relative(root, path.resolve(MCP, f)))
    .sort();
}

export function fingerprint(bundle: string): string {
  return createHash("sha256").update(bundle).digest("hex");
}

/** L'empreinte écrite en tête de la copie versionnée. */
export const FINGERPRINT_RE = /^\/\/ Empreinte du regroupement : ([0-9a-f]{64})$/m;

async function main(): Promise<void> {
  const bundle = await bundleLinkPlan();
  const body = [
    "// Généré par `npm run sync:link` depuis app/src/lib/interviews/link.ts (et ce qu'il importe). Ne pas éditer.",
    "// biome-ignore-all lint: code de l'app regroupé par esbuild, relu et testé à la source (app/src/lib/).",
    `// Empreinte du regroupement : ${fingerprint(bundle)}`,
    "// @ts-nocheck — typé par la façade src/kairo/rattachement.ts.",
    "",
    bundle,
  ].join("\n");
  await writeFile(LINK_PLAN_OUT, body);
  execFileSync(path.join(MCP, "node_modules", ".bin", "biome"), ["check", "--write", LINK_PLAN_OUT], { cwd: MCP, stdio: "ignore" });
  process.stderr.write(`link-plan ${(Buffer.byteLength(body) / 1024).toFixed(1)} Ko\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
