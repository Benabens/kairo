/**
 * Copie dans l'app la liste des outils et des prompts du serveur MCP PUBLIC (le vrai registre de
 * `mcp/`, découvert comme au démarrage du serveur) pour la page `/mcp` et `/mcp.md`. Seuls les
 * outils servis en HTTP (`transports` absent ou avec `http-bearer`) : un outil stdio seul
 * (`ajouter_capture`) n'existe pas pour un client distant.
 *
 * L'app est livrée sans `mcp/` : la copie est VERSIONNÉE (`src/lib/mcp/generated/tools.ts`) ;
 * `src/lib/__tests__/mcp-tools.test.mts` échoue si elle diffère du registre (même principe que
 * les `sync:*` de `mcp/`). Il faut `mcp/node_modules` (`npm ci` dans `mcp/`).
 *
 *   npm run sync:mcp-tools
 */
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const MCP_ROOT = path.resolve(APP, "..", "mcp");
export const OUT = path.join(APP, "src", "lib", "mcp", "generated", "tools.ts");

export interface McpToolsSnapshot {
  version: string;
  tools: { name: string; title: string; write: boolean }[];
  prompts: { name: string; title: string }[];
}

type Tool = { name: string; title: string; annotations: { readOnlyHint: boolean }; transports?: readonly string[] };
type Prompt = { name: string; title: string };

/** Le registre tel que le serveur HTTP le publie, réduit à ce que la page montre. */
export async function readMcpTools(mcpRoot = MCP_ROOT): Promise<McpToolsSnapshot> {
  const src = path.join(mcpRoot, "src");
  const { discoverRegistry } = (await import(pathToFileURL(path.join(src, "core", "registry.ts")).href)) as {
    discoverRegistry: (root: string) => Promise<{ tools: readonly Tool[]; prompts: readonly Prompt[] }>;
  };
  const reg = await discoverRegistry(src);
  const { version } = JSON.parse(await readFile(path.join(mcpRoot, "package.json"), "utf8")) as { version: string };
  return {
    version,
    tools: reg.tools
      .filter((t) => !t.transports || t.transports.includes("http-bearer"))
      .map((t) => ({ name: t.name, title: t.title, write: !t.annotations.readOnlyHint })),
    prompts: reg.prompts.map((p) => ({ name: p.name, title: p.title })),
  };
}

export function renderSnapshot(s: McpToolsSnapshot): string {
  return [
    "// Généré par `npm run sync:mcp-tools` depuis le registre de mcp/ (serveur HTTP public). Ne pas éditer.",
    'import type { McpToolsSnapshot } from "../tools";',
    "",
    `export const MCP_SNAPSHOT: McpToolsSnapshot = ${JSON.stringify(s, null, 2)};`,
    "",
  ].join("\n");
}

async function main(): Promise<void> {
  const snap = await readMcpTools();
  await writeFile(OUT, renderSnapshot(snap));
  process.stderr.write(`mcp-tools : ${snap.tools.length} outils, ${snap.prompts.length} prompts (serveur ${snap.version})\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((err) => {
    console.error(err);
    process.exitCode = 1;
  });
}
