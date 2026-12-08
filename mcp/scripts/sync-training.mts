/**
 * Copie le moteur d'entraînement de l'app (`app/src/lib/training/` : FSRS-6, choix de la prochaine
 * question, assemblage des questions, catalogue des questions vues en vrai) et le vocabulaire des
 * compétences (`questions/tags.ts`) et la veille (`leviers/veille.ts`), regroupés par esbuild dans `src/kairo/generated/training.ts`.
 *
 * Le serveur MCP est livré seul (image `mcp/`) : il ne peut pas lire `app/` à l'exécution. La copie
 * est VERSIONNÉE ; `src/kairo/entrainement.test.mts` échoue si elle diffère de la source de l'app.
 *
 *   npm run sync:training
 */
import { execFileSync } from "node:child_process";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { APP_LIB, fingerprint } from "./sync-link.mts";

const MCP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const TRAINING_OUT = path.join(MCP, "src", "kairo", "generated", "training.ts");

/** Ce que le MCP prend à l'app, rien de plus. */
const ENTRY = [
  'export { schedule, RETENTION, MAX_INTERVAL } from "./training/fsrs";',
  'export { SPACES, SPACE_LABELS, GRADES, GRADE_LABELS, isGrade, isSpace, itemState, pickNext, standing, MASTERED_STABILITY } from "./training/plan";',
  'export { trainingItems, lastPassages, nextPassage, trainingDay, companyMatchKey, TRAINING_TIME_ZONE } from "./training/items";',
  'export { REAL_QUESTIONS, validateRealQuestions } from "./training/real-questions";',
  'export { normalizeTag, tagLabel, vocabularyKey, isTagKey } from "./questions/tags";',
  'export { citedSkills, cleanSkills, skillKey, cleanSourceUrl, cleanPriority, cleanProjects, cleanSources, projectProgress, priorityOf, PRIORITY_LABELS, SKILL_PRIORITIES, MAX_SKILLS, MAX_PROJECTS, MAX_SOURCES, MAX_NOTES, MAX_ROLE } from "./leviers/veille";',
  'export { parseDemand, parseDemandOffers, offersLabel, whyNext, roleRule } from "./leviers/demand";',
].join("\n");

const OPTIONS = {
  stdin: { contents: ENTRY, resolveDir: APP_LIB, loader: "ts" as const, sourcefile: "mcp-training-entry.ts" },
  absWorkingDir: MCP,
  bundle: true,
  format: "esm" as const,
  platform: "neutral" as const,
  write: false as const,
  logLevel: "silent" as const,
};

/** Le regroupement tel qu'esbuild le rend (déterministe pour une même source et un même esbuild). */
export async function bundleTraining(lib = APP_LIB): Promise<string> {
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

/** Les fichiers de l'app regroupés (pour le filtre de chemins de ci-mcp), relatifs à la racine du dépôt. */
export async function trainingInputs(lib = APP_LIB): Promise<string[]> {
  const out = await build({ ...OPTIONS, stdin: { ...OPTIONS.stdin, resolveDir: lib }, metafile: true });
  const root = path.resolve(MCP, "..");
  return Object.keys(out.metafile.inputs)
    .filter((f) => !f.includes("mcp-training-entry"))
    .map((f) => path.relative(root, path.resolve(MCP, f)))
    .sort();
}

async function main(): Promise<void> {
  const bundle = await bundleTraining();
  const body = [
    "// Généré par `npm run sync:training` depuis app/src/lib/training/ et questions/tags.ts. Ne pas éditer.",
    "// biome-ignore-all lint: code de l'app regroupé par esbuild, relu et testé à la source (app/src/lib/).",
    `// Empreinte du regroupement : ${fingerprint(bundle)}`,
    "// @ts-nocheck — typé par la façade src/kairo/entrainement.ts.",
    "",
    bundle,
  ].join("\n");
  await writeFile(TRAINING_OUT, body);
  execFileSync(path.join(MCP, "node_modules", ".bin", "biome"), ["check", "--write", TRAINING_OUT], { cwd: MCP, stdio: "ignore" });
  process.stderr.write(`training ${(Buffer.byteLength(body) / 1024).toFixed(1)} Ko\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
