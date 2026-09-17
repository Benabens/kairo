/**
 * Pont Kairo ↔ Trame — helpers purs, partagés client/serveur.
 *
 * Le rapprochement réel se fait en SQL (`trame.organization_match_key`, alias
 * explicites). Ici seulement : une clé de cache grossière côté client, le lien
 * profond vers la fiche Trame et deux formats d'affichage.
 */
import { formatDateShort } from "./format";
import type { TrameContact } from "./types";

/** Clé de cache : une même entreprise (à la casse et aux espaces près) → un seul appel. */
export function trameCompanyKey(company: string): string {
  return company.trim().toLowerCase();
}

const TRAME_URL = (process.env.NEXT_PUBLIC_TRAME_URL ?? "").replace(/\/+$/, "");

/** Fiche du contact dans Trame (`/contacts/<slug>`), ou null sans NEXT_PUBLIC_TRAME_URL. */
export function trameContactUrl(slug: string): string | null {
  return TRAME_URL ? `${TRAME_URL}/contacts/${encodeURIComponent(slug)}` : null;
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
