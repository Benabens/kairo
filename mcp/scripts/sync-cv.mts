/**
 * Copie les règles de « Mon CV » de l'APP pour le serveur MCP (refonte du 02/11, brief cv-v3) — le
 * code de l'app, pas une réécriture : la Fiche rangée par la Discussion (`cv/fiche.ts`), le Jury et
 * ses décisions (`cv/adapt.ts` : verdicts, ordre de bataille, conflits, Version adaptée, plan du
 * Crible), et le PDF adapté (`cv/pdf.ts`, sur pdf-lib, dépendance du MCP). Regroupés par esbuild dans
 * `src/kairo/generated/cv-rules.ts`.
 *
 * Le serveur MCP est livré seul (image `mcp/`) : il ne peut pas lire `app/` à l'exécution. La copie
 * est VERSIONNÉE et porte l'empreinte du regroupement ; `src/kairo/cv.test.mts` échoue si le code de
 * l'app a changé sans `npm run sync:cv` (même principe que `sync:link`).
 *
 *   npm run sync:cv
 */
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const MCP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const APP_LIB = path.resolve(MCP, "..", "app", "src", "lib");
export const CV_RULES_OUT = path.join(MCP, "src", "kairo", "generated", "cv-rules.ts");

/** Ce que le MCP prend à l'app, rien de plus (esbuild ne garde que ce qui est atteint). */
const ENTRY = [
  'export { ficheView, parseChatFiche, parseMessages, PART_LABEL, FICHE_PARTS, MATERIAL_LABEL, openerFor } from "./cv/fiche";',
  'export { parseSheet, firstLine } from "./cv/sheet";',
  'export { parseAdaptation, choose, chooseInConflict, conflictsOf, verdictsOf, battleOf, progressOf, trayOf, needsConfirm, isDecided, effectiveCorrections, adaptedVersion, basePlan, changedLines, revertMessage, digestOf, targetsSummary, JUDGES, SEVERITIES, isText, panelItems } from "./cv/adapt";',
  'export { composePdf, TooLong } from "./cv/pdf";',
].join("\n");

const OPTIONS = {
  stdin: { contents: ENTRY, resolveDir: APP_LIB, loader: "ts" as const, sourcefile: "mcp-cv-entry.ts" },
  // Les commentaires de chemin du regroupement dépendent du dossier de travail : figé, pour l'empreinte.
  absWorkingDir: MCP,
  bundle: true,
  format: "esm" as const,
  platform: "neutral" as const,
  target: "es2022",
  // pdf-lib est une dépendance du MCP (package.json), pas recopiée.
  external: ["pdf-lib"],
  minify: false,
  legalComments: "none" as const,
  charset: "utf8" as const,
  write: false,
  logLevel: "silent" as const,
};

/** Le regroupement tel qu'esbuild le rend (déterministe pour une même source et un même esbuild). */
export async function bundleCvRules(lib = APP_LIB): Promise<string> {
  const out = await build({ ...OPTIONS, stdin: { ...OPTIONS.stdin, resolveDir: lib } });
  return out.outputFiles[0].text;
}

/** Les fichiers de l'app que le regroupement contient (chemins depuis la racine du dépôt). */
export async function cvRulesInputs(lib = APP_LIB): Promise<string[]> {
  const out = await build({ ...OPTIONS, stdin: { ...OPTIONS.stdin, resolveDir: lib }, metafile: true });
  const root = path.resolve(MCP, "..");
  return Object.keys(out.metafile.inputs)
    .filter((f) => !f.includes("mcp-cv-entry"))
    .map((f) => path.relative(root, path.resolve(MCP, f)))
    .sort();
}

export function fingerprint(bundle: string): string {
  return createHash("sha256").update(bundle).digest("hex");
}

/** L'empreinte écrite en tête de la copie versionnée. */
export const FINGERPRINT_RE = /^\/\/ Empreinte du regroupement : ([0-9a-f]{64})$/m;

async function main(): Promise<void> {
  const bundle = await bundleCvRules();
  const body = [
    "// Généré par `npm run sync:cv` depuis app/src/lib/cv/ (fiche, adapt, pdf et ce qu'ils importent). Ne pas éditer.",
    "// biome-ignore-all lint: code de l'app regroupé par esbuild, relu et testé à la source (app/src/lib/).",
    `// Empreinte du regroupement : ${fingerprint(bundle)}`,
    "// @ts-nocheck — typé par la façade src/kairo/cv.ts.",
    "",
    bundle,
  ].join("\n");
  await writeFile(CV_RULES_OUT, body);
  execFileSync(path.join(MCP, "node_modules", ".bin", "biome"), ["check", "--write", CV_RULES_OUT], { cwd: MCP, stdio: "ignore" });
  process.stderr.write(`cv-rules ${(Buffer.byteLength(body) / 1024).toFixed(1)} Ko\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
