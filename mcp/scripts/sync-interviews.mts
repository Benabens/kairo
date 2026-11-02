/**
 * Copie les règles de SAISIE des Entretiens — le code de l'APP, pas une réécriture :
 * `app/src/lib/interviews/input.ts` (ce que le serveur de l'app accepte d'un formulaire : nettoyage,
 * bornes, défauts) et `model.ts` (types, résultats, difficultés, libellés), regroupés par esbuild
 * dans `src/kairo/generated/interview-input.ts`.
 *
 * Le serveur MCP est livré seul (image `mcp/`) : il ne peut pas lire `app/` à l'exécution. La copie
 * est VERSIONNÉE et porte l'empreinte du regroupement ; `src/kairo/saisie.test.mts` échoue si le
 * code de l'app a changé sans `npm run sync:interviews` (même principe que `sync:link`).
 *
 *   npm run sync:interviews
 */
import { execFileSync } from "node:child_process";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { APP_LIB, fingerprint } from "./sync-link.mts";

const MCP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const INTERVIEW_INPUT_OUT = path.join(MCP, "src", "kairo", "generated", "interview-input.ts");

/** Ce que le MCP prend à l'app, rien de plus. */
const ENTRY = [
  'export { parseInterviewInput, parseExerciseInput, parseAnswerInput, prose } from "./interviews/input";',
  'export { sniffImage, captureProblem } from "./interviews/captures";',
  "export {",
  "  INTERVIEW_KINDS, OUTCOMES, DIFFICULTIES, KIND_LABELS, OUTCOME_LABELS, DIFFICULTY_LABELS,",
  "  DEFAULT_ANSWER_LANGUAGE, PROSE_LANGUAGE, DEFAULT_KIND,",
  "  CAPTURE_MIMES, CAPTURE_MAX_BYTES, CAPTURE_BUCKET, capturePath,",
  '} from "./interviews/model";',
].join("\n");

const OPTIONS = {
  stdin: { contents: ENTRY, resolveDir: APP_LIB, loader: "ts" as const, sourcefile: "mcp-interviews-entry.ts" },
  absWorkingDir: MCP,
  bundle: true,
  format: "esm" as const,
  platform: "neutral" as const,
  write: false as const,
  logLevel: "silent" as const,
};

/** Le regroupement tel qu'esbuild le rend (déterministe pour une même source et un même esbuild). */
export async function bundleInterviewInput(lib = APP_LIB): Promise<string> {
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
export async function interviewInputInputs(lib = APP_LIB): Promise<string[]> {
  const out = await build({ ...OPTIONS, stdin: { ...OPTIONS.stdin, resolveDir: lib }, metafile: true });
  const root = path.resolve(MCP, "..");
  return Object.keys(out.metafile.inputs)
    .filter((f) => !f.includes("mcp-interviews-entry"))
    .map((f) => path.relative(root, path.resolve(MCP, f)))
    .sort();
}

async function main(): Promise<void> {
  const bundle = await bundleInterviewInput();
  const body = [
    "// Généré par `npm run sync:interviews` depuis app/src/lib/interviews/input.ts et model.ts. Ne pas éditer.",
    "// biome-ignore-all lint: code de l'app regroupé par esbuild, relu et testé à la source (app/src/lib/).",
    `// Empreinte du regroupement : ${fingerprint(bundle)}`,
    "// @ts-nocheck — typé par la façade src/kairo/saisie.ts.",
    "",
    bundle,
  ].join("\n");
  await writeFile(INTERVIEW_INPUT_OUT, body);
  execFileSync(path.join(MCP, "node_modules", ".bin", "biome"), ["check", "--write", INTERVIEW_INPUT_OUT], { cwd: MCP, stdio: "ignore" });
  process.stderr.write(`interview-input ${(Buffer.byteLength(body) / 1024).toFixed(1)} Ko\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
