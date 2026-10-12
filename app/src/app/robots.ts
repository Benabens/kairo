import type { MetadataRoute } from "next";

/**
 * L'app est un espace privé : rien à indexer, sauf la porte d'entrée et les pages légales
 * (liées depuis la page de paiement). Le site public est la landing, sur l'autre domaine.
 */
export default function robots(): MetadataRoute.Robots {
  return { rules: [{ userAgent: "*", allow: ["/login", "/legal/"], disallow: "/" }] };
}
