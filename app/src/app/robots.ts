import type { MetadataRoute } from "next";

/**
 * L'app est un espace privé : rien à indexer, sauf la porte d'entrée, les pages légales (liées
 * depuis la page de paiement) et « Kairo dans ton assistant » (/mcp, sa version Markdown,
 * /llms.txt, la fiche du serveur). Le site public est la landing, sur l'autre domaine.
 * `/mcp$` : la page seule, pas un futur `/mcpxyz`.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: "*", allow: ["/login", "/legal/", "/mcp$", "/mcp.md", "/llms.txt", "/.well-known/mcp/"], disallow: "/" }],
  };
}
