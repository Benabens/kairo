/**
 * Bloc « Ton réseau ici » de la fiche d'offre — helpers purs, partagés
 * client/serveur. Le rapprochement réel se fait en SQL
 * (`reseau.organization_match_key`, alias explicites) ; ici seulement une clé de
 * cache grossière côté client et des formats d'affichage.
 */
import { formatDateShort } from "../format";
import type { NetworkContact } from "../types";

/** Clé de cache : une même entreprise (à la casse et aux espaces près) → un seul appel. */
export function companyKey(company: string): string {
  return company.trim().toLowerCase();
}

export function nameInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  const first = parts[0][0] ?? "";
  const last = parts.length > 1 ? (parts[parts.length - 1][0] ?? "") : "";
  return (first + last).toUpperCase();
}

/** « Dernier contact 2 sept. 2026 · Relance LinkedIn », ou null. */
export function lastContactLine(c: NetworkContact): string | null {
  const when = c.lastInteractionAt ?? c.lastContactAt;
  if (!when) return null;
  const base = `Dernier contact ${formatDateShort(when)}`;
  return c.lastInteractionTitle ? `${base} · ${c.lastInteractionTitle}` : base;
}
