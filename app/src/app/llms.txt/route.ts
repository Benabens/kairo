import { llmsTxt } from "@/lib/mcp/guide";

/** `/llms.txt` (llmstxt.org) : ce qu'un assistant doit lire pour connecter Kairo (publique, statique). */
export const dynamic = "force-static";

export function GET() {
  return new Response(llmsTxt(), {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=3600" },
  });
}
