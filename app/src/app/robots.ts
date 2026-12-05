import type { MetadataRoute } from "next";

/**
 * L'app est un espace privé : rien à indexer, sauf la porte d'entrée, les pages légales (liées
 * depuis la page de paiement) et « Kairo dans ton assistant » (/mcp, sa version Markdown,
 * /llms.txt, la fiche du serveur). Le site public est la landing, sur l'autre domaine.
 * `/mcp$` : la page seule, pas un futur `/mcpxyz` (redirigée vers la landing depuis le 27/11 : les robots doivent pouvoir
 * suivre). `/$` et `/og/` : l'accueil (→ /login) et l'image de partage, que LinkedIn, X, Slack… lisent en respectant ce
 * fichier (27/11 : l'aperçu de app.kairocareer.app restait vide, `/` et `/logo/og.png` leur étaient interdits).
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: "*", allow: ["/$", "/login", "/og/", "/legal/", "/fr/legal/", "/mcp$", "/mcp.md", "/llms.txt", "/.well-known/mcp/"], disallow: "/" }],
  };
}
