/**
 * Pont offres ↔ Réseau (schéma `trame`) — helpers purs, partagés client/serveur.
 *
 * Le rapprochement réel se fait en SQL (`trame.organization_match_key`, alias
 * explicites). Ici seulement : une clé de cache grossière côté client et des
 * formats d'affichage. Trame n'existe plus comme app (fusion du 28/09) : plus
 * aucun lien sortant, la fiche du contact s'ouvre dans l'espace Réseau.
 */
import { formatDateShort } from "./format";
import type { TrameContact } from "./types";

/** Clé de cache : une même entreprise (à la casse et aux espaces près) → un seul appel. */
export function trameCompanyKey(company: string): string {
  return company.trim().toLowerCase();
}

export function trameInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  const first = parts[0][0] ?? "";
  const last = parts.length > 1 ? (parts[parts.length - 1][0] ?? "") : "";
  return (first + last).toUpperCase();
}

/** « Rencontré·e · Forum EPFL · 12 mars — stand UBS », ou null si rien n'est connu. */
export function trameMetLine(c: TrameContact): string | null {
  const bits: string[] = [];
  if (c.metAt) bits.push(`Rencontré·e · ${c.metAt}`);
  if (c.metOn) bits.push(formatDateShort(c.metOn));
  let line = bits.join(" · ");
  if (c.metContext) line = line ? `${line} — ${c.metContext}` : c.metContext;
  return line || null;
}

/** « Dernier contact 2 sept. 2026 · Relance LinkedIn », ou null. */
export function trameLastContactLine(c: TrameContact): string | null {
  const when = c.lastInteractionAt ?? c.lastContactAt;
  if (!when) return null;
  const base = `Dernier contact ${formatDateShort(when)}`;
  return c.lastInteractionTitle ? `${base} · ${c.lastInteractionTitle}` : base;
}
