/**
 * Outils et prompts du serveur MCP public, tels que la page `/mcp` les liste. La liste vient du
 * registre de `mcp/` (`npm run sync:mcp-tools`), jamais recopiée à la main.
 */
import { MCP_SNAPSHOT } from "./generated/tools";

export interface McpToolsSnapshot {
  /** Version du serveur (`mcp/package.json`). */
  version: string;
  /** Triés par nom, comme `tools/list`. `write` : l'outil modifie le compte (annotation `readOnlyHint` fausse). */
  tools: { name: string; title: string; write: boolean }[];
  prompts: { name: string; title: string }[];
}

export const MCP_SERVER_VERSION = MCP_SNAPSHOT.version;
export const MCP_READ_TOOLS = MCP_SNAPSHOT.tools.filter((t) => !t.write);
export const MCP_WRITE_TOOLS = MCP_SNAPSHOT.tools.filter((t) => t.write);
export const MCP_PROMPTS = MCP_SNAPSHOT.prompts;
