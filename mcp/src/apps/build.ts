/**
 * Construit les vues MCP Apps : `src/apps/client/views/<vue>.ts` (+ `client/styles.css`) →
 * un document HTML autonome par vue, écrit dans `src/apps/generated/<vue>.ts` (module qui
 * exporte la chaîne). Les modules générés sont VERSIONNÉS : `npm run build` (tsc seul) les
 * emporte dans `dist/` sans esbuild en production, et `src/apps/views.test.mts` échoue si un
 * fichier du client a changé sans `npm run build:apps`.
 *
 *   npm run build:apps
 *
 * Script de développement : jamais importé par le serveur.
 */
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build, transform } from "esbuild";
import { viewDocument } from "./page.js";

export const VIEW_NAMES = ["echeances", "entretiens", "offre", "offres", "pipeline"] as const;
export type ViewName = (typeof VIEW_NAMES)[number];

const TITLES: Record<ViewName, string> = {
  echeances: "Kairo — Échéances",
  entretiens: "Kairo — Entretiens",
  offre: "Kairo — Fiche de l'offre",
  offres: "Kairo — Offres",
  pipeline: "Kairo — Candidatures",
};

const APPS_DIR = path.dirname(fileURLToPath(import.meta.url));
/** Sous tsx, ce fichier vit dans src/apps ; après build, dans dist/apps : on vise toujours src. */
const SRC_APPS = path.resolve(APPS_DIR, "..", "..", "src", "apps");

export async function bundleView(view: ViewName): Promise<string> {
  const js = await build({
    entryPoints: [path.join(SRC_APPS, "client", "views", `${view}.ts`)],
    bundle: true,
    format: "iife",
    platform: "browser",
    target: ["es2022", "chrome111", "safari16.4", "firefox113"],
    minify: true,
    legalComments: "none",
    charset: "utf8",
    write: false,
    logLevel: "silent",
  });
  const css = await transform(await readFile(path.join(SRC_APPS, "client", "styles.css"), "utf8"), {
    loader: "css",
    minify: true,
    charset: "utf8",
    target: ["chrome111", "safari16.4", "firefox113"],
  });
  return viewDocument({ title: TITLES[view], css: css.code.trim(), js: js.outputFiles[0].text.trim() });
}

export function generatedModule(view: ViewName, html: string): string {
  return [
    `// Généré par \`npm run build:apps\` depuis src/apps/client/ (vue « ${view} »). Ne pas éditer.`,
    "// biome-ignore-all lint: bundle minifié généré, relu à la source (src/apps/client/).",
    // Gabarit littéral (que le formateur ne réécrit pas) : `\`, « ` » et « ${ » échappés.
    `export default \`${html.replace(/\\/g, "\\\\").replace(/`/g, "\\`").replace(/\$\{/g, "\\${")}\`;`,
    "",
  ].join("\n");
}

export function generatedPath(view: ViewName): string {
  return path.join(SRC_APPS, "generated", `${view}.ts`);
}

async function main(): Promise<void> {
  for (const view of VIEW_NAMES) {
    const html = await bundleView(view);
    await writeFile(generatedPath(view), generatedModule(view, html));
    process.stderr.write(`${view.padEnd(10)} ${(Buffer.byteLength(html) / 1024).toFixed(1)} Ko\n`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((err) => {
    console.error(err);
    process.exitCode = 1;
  });
}
