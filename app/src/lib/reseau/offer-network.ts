/**
 * Bloc « Ton réseau ici » de la fiche d'offre — helpers purs, partagés
 * client/serveur. Le rapprochement réel se fait en SQL
 * (`reseau.organization_match_key`, alias explicites) ; ici seulement la clé du
 * cache par entreprise côté client (grossière : casse et espaces) et un format d'affichage.
 */
import { formatDateShort } from "../format";
import type { OfferContact } from "../types";

/** Clé de cache : une même entreprise (à la casse et aux espaces près) → un seul appel. */
export function offerNetworkCacheKey(company: string): string {
  return company.trim().toLowerCase();
}

/** « Dernier échange 2 sept. · Relance LinkedIn » (glossaire : « dernier échange »), ou null. */
export function lastContactLine(
  c: Pick<OfferContact, "lastInteractionAt" | "lastContactAt" | "lastInteractionTitle">,
): string | null {
  const when = c.lastInteractionAt ?? c.lastContactAt;
  if (!when) return null;
  const base = `Dernier échange ${formatDateShort(when)}`;
  return c.lastInteractionTitle ? `${base} · ${c.lastInteractionTitle}` : base;
}
