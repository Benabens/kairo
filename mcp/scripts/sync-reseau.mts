/**
 * Copie les règles PURES du Réseau — le code de l'APP, pas une réécriture : `app/src/lib/reseau/`
 * (`phone.ts` : numéro en E.164 ; `contacts.ts` : slug et nom affiché ; `capture.ts` : la chaîne de la
 * Capture — lecture tolérante d'une fiche proposée, citations vérifiées, « rien qui ne soit dans la
 * note », brouillon de validation, changements de liens proposés ; `relations.ts` : poste
 * principal, type d'un lien lu en base ; `carnet-import.ts` : profil LinkedIn et e-mail ramenés à
 * leur forme de comparaison ; `types.ts` : valeurs admises), regroupées par esbuild dans
 * `src/kairo/generated/reseau-rules.ts`.
 *
 * Les ÉCRITURES de l'app (`reseau/actions.ts`, actions serveur Next) ne se copient pas ainsi : elles
 * lisent la session de Next. Le MCP écrit les mêmes lignes (`src/kairo/reseau-ecriture.ts`), et le
 * témoin `src/kairo/reseau-ecriture.test.mts` exécute les VRAIES actions de l'app contre le faux
 * Supabase pour prouver que les lignes sont identiques.
 *
 *   npm run sync:reseau
 */
import { execFileSync } from "node:child_process";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { APP_LIB, fingerprint } from "./sync-link.mts";

const MCP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const RESEAU_RULES_OUT = path.join(MCP, "src", "kairo", "generated", "reseau-rules.ts");

/** Ce que le MCP prend à l'app, rien de plus (esbuild ne garde que ce qui est atteint). */
const ENTRY = [
  'export { normalizePhone } from "./reseau/phone";',
  'export { slugFor, displayName } from "./reseau/contacts";',
  "export {",
  "  orgNameKey, quoteFound, planAffiliationChanges, parseExtraction, groundExtraction, draftFromExtraction, draftBlocker,",
  '} from "./reseau/capture";',
  'export { primaryToSet, relationFromDb, relationLabel, RELATION_LABELS, RELATION_UNSET_LABEL } from "./reseau/relations";',
  'export { linkedinProfileUrl, cleanEmail } from "./reseau/carnet-import";',
  'export { RELATION_KINDS, ORG_KINDS, INTERACTION_KINDS, TIE_KINDS } from "./reseau/types";',
].join("\n");

const OPTIONS = {
  stdin: { contents: ENTRY, resolveDir: APP_LIB, loader: "ts" as const, sourcefile: "mcp-reseau-entry.ts" },
  absWorkingDir: MCP,
  bundle: true,
  format: "esm" as const,
  platform: "neutral" as const,
  write: false as const,
  logLevel: "silent" as const,
};

/** Le regroupement tel qu'esbuild le rend (déterministe pour une même source et un même esbuild). */
export async function bundleReseauRules(lib = APP_LIB): Promise<string> {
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
export async function reseauRulesInputs(lib = APP_LIB): Promise<string[]> {
  const out = await build({ ...OPTIONS, stdin: { ...OPTIONS.stdin, resolveDir: lib }, metafile: true });
  const root = path.resolve(MCP, "..");
  return Object.keys(out.metafile.inputs)
    .filter((f) => !f.includes("mcp-reseau-entry"))
    .map((f) => path.relative(root, path.resolve(MCP, f)))
    .sort();
}

async function main(): Promise<void> {
  const bundle = await bundleReseauRules();
  const body = [
    "// Généré par `npm run sync:reseau` depuis app/src/lib/reseau/ (phone, contacts, capture, relations, carnet-import, types). Ne pas éditer.",
    "// biome-ignore-all lint: code de l'app regroupé par esbuild, relu et testé à la source (app/src/lib/).",
    `// Empreinte du regroupement : ${fingerprint(bundle)}`,
    "// @ts-nocheck — typé par la façade src/kairo/reseau-ecriture.ts.",
    "",
    bundle,
  ].join("\n");
  await writeFile(RESEAU_RULES_OUT, body);
  execFileSync(path.join(MCP, "node_modules", ".bin", "biome"), ["check", "--write", RESEAU_RULES_OUT], { cwd: MCP, stdio: "ignore" });
  process.stderr.write(`reseau-rules ${(Buffer.byteLength(body) / 1024).toFixed(1)} Ko\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
