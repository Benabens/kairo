import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";

/** Résultat normal : texte lisible par un humain + données structurées pour le modèle. */
export function ok(text: string, structuredContent: object): CallToolResult {
  return { content: [{ type: "text", text }], structuredContent: structuredContent as Record<string, unknown> };
}

/** Erreur métier (entrée invalide, offre introuvable…) — jamais une exception MCP brute. */
export function fail(message: string): CallToolResult {
  return { content: [{ type: "text", text: message }], isError: true };
}
