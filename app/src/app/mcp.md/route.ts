import { mcpMarkdown } from "@/lib/mcp/guide";

/** `/mcp.md` : la page « Kairo dans ton assistant » en Markdown, pour un assistant (publique, statique). */
export const dynamic = "force-static";

export function GET() {
  return new Response(mcpMarkdown(), {
    headers: { "Content-Type": "text/markdown; charset=utf-8", "Cache-Control": "public, max-age=3600" },
  });
}
