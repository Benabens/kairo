import { mcpServerCard } from "@/lib/mcp/guide";

/** Fiche du serveur MCP (SEP-2127, MCP Server Cards), publique et statique ; lue par les annuaires et les clients. */
export const dynamic = "force-static";

export function GET() {
  return Response.json(mcpServerCard(), {
    headers: { "Cache-Control": "public, max-age=3600", "Access-Control-Allow-Origin": "*" },
  });
}
