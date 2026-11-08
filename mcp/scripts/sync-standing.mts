/**
 * Copie les mots PURS de la file à candidater (migration 199) — le code de l'APP, pas une
 * réécriture : `app/src/lib/apply-standing.ts` (`parseStandingMap`, `inboxMarkOf`, `STEP_WORDS` :
 * lire `standing` tel que la base le rend, et le dire comme l'Inbox), regroupés par esbuild dans
 * `src/kairo/generated/apply-standing.ts`. Le calcul reste en base (`inbox_standing`).
 *
 *   npm run sync:standing
 */

import { execFileSync } from "node:child_process";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { APP_LIB, fingerprint } from "./sync-link.mts";

const MCP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const STANDING_OUT = path.join(MCP, "src", "kairo", "generated", "apply-standing.ts");

/** Ce que le MCP prend à l'app, rien de plus (esbuild ne garde que ce qui est atteint). */
const ENTRY = [
  'export { parseApplyStanding, parseStandingMap, inboxMarkOf, STEP_WORDS } from "./apply-standing";',
].join("\n");

const OPTIONS = {
  stdin: { contents: ENTRY, resolveDir: APP_LIB, loader: "ts" as const, sourcefile: "mcp-standing-entry.ts" },
  absWorkingDir: MCP,
  bundle: true,
  format: "esm" as const,
  platform: "neutral" as const,
  write: false as const,
  logLevel: "silent" as const,
};

/** Le regroupement tel qu'esbuild le rend (déterministe pour une même source et un même esbuild). */
export async function bundleStanding(lib = APP_LIB): Promise<string> {
  const out = await build({
    ...OPTIONS,
    stdin: { ...OPTIONS.stdin, resolveDir: lib },
    target: "es2022",
    minify: false,
    legalComments: "none",
    charset: "utf8",
  });
  return out.outputFiles[0].text;
}

/** Les fichiers de l'app que le regroupement contient (chemins depuis la racine du dépôt). */
export async function standingInputs(lib = APP_LIB): Promise<string[]> {
  const out = await build({ ...OPTIONS, stdin: { ...OPTIONS.stdin, resolveDir: lib }, metafile: true });
  const root = path.resolve(MCP, "..");
  return Object.keys(out.metafile.inputs)
    .filter((f) => !f.includes("mcp-standing-entry"))
    .map((f) => path.relative(root, path.resolve(MCP, f)))
    .sort();
}

async function main(): Promise<void> {
  const bundle = await bundleStanding();
  const body = [
    "// Généré par `npm run sync:standing` depuis app/src/lib/apply-standing.ts (et ce qu'il importe). Ne pas éditer.",
    "// biome-ignore-all lint: code de l'app regroupé par esbuild, relu et testé à la source (app/src/lib/).",
    `// Empreinte du regroupement : ${fingerprint(bundle)}`,
    "// @ts-nocheck — typé par la façade src/kairo/file.ts.",
    "",
    bundle,
  ].join("\n");
  await writeFile(STANDING_OUT, body);
  execFileSync(path.join(MCP, "node_modules", ".bin", "biome"), ["check", "--write", STANDING_OUT], { cwd: MCP, stdio: "ignore" });
  process.stderr.write(`apply-standing ${(Buffer.byteLength(body) / 1024).toFixed(1)} Ko\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
