/**
 * Liste des contacts — fonctions pures (recherche, filtres, tri, facettes),
 * comme `lib/inbox.ts` pour l'Inbox. Le composant ne fait que les brancher.
 */
import { foldText } from "../search";
import { dayDiff, sinceLabel } from "./dates";
import { headlineAffiliation, sortAffiliations } from "./relations";
import type { Contact } from "./types";

/** active ≤ 60 j · cooling ≤ 100 j · cold au-delà · unknown = jamais daté. */
export type Freshness = "active" | "cooling" | "cold" | "unknown";

export function daysSinceContact(c: Pick<Contact, "lastContactAt">, todayIso: string): number | null {
  return c.lastContactAt ? Math.max(0, dayDiff(c.lastContactAt, todayIso)) : null;
}

export function freshnessOf(days: number | null): Freshness {
  if (days === null) return "unknown";
  if (days <= 60) return "active";
  if (days <= 100) return "cooling";
  return "cold";
}

export const FRESHNESS_LABELS: Record<Freshness, string> = {
  active: "Relation active",
  cooling: "À relancer bientôt",
  cold: "À réchauffer",
  unknown: "Jamais contacté",
};

export function lastContactLabel(c: Pick<Contact, "lastContactAt">, todayIso: string): string {
  return sinceLabel(daysSinceContact(c, todayIso));
}

/** Nom affiché d'une ligne `reseau.person`. */
export function displayName(p: { firstName: string | null; lastName: string | null; descriptor: string | null }): {
  name: string;
  nameKnown: boolean;
} {
  const full = [p.firstName, p.lastName].map((s) => s?.trim()).filter(Boolean).join(" ");
  if (p.firstName?.trim()) return { name: full, nameKnown: true };
  return { name: p.descriptor?.trim() || full || "Contact sans nom", nameKnown: false };
}

/** « PM » pour Paul Martin ; « ? » quand seul un descripteur est connu. */
export function initialsOf(c: Pick<Contact, "name" | "nameKnown">): string {
  if (!c.nameKnown) return "?";
  const parts = c.name.split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? "";
  const last = parts.length > 1 ? parts[parts.length - 1][0] : "";
  return (first + last).toUpperCase() || "?";
}

/** « Trader · Société Générale », sans répéter une organisation déjà citée dans le poste. */
export function roleLine(c: Pick<Contact, "title" | "affiliations">, todayIso: string): string {
  const head = headlineAffiliation(c.affiliations, todayIso);
  const title = c.title?.trim() || head?.role?.trim() || "";
  const org = head?.orgName ?? "";
  if (!title) return org;
  if (!org || foldText(title).includes(foldText(org))) return title;
  return `${title} · ${org}`;
}

/* ------------------------------------------------------------------ */
/* Recherche, filtres, tri                                            */
/* ------------------------------------------------------------------ */

export type ContactSort = "recent" | "cold" | "name";
export const SORT_LABELS: Record<ContactSort, string> = {
  recent: "Échange le plus récent",
  cold: "À réchauffer d'abord",
  name: "Nom",
};

export interface ContactFilter {
  query: string;
  groupId: string | null;
  orgId: string | null;
  tag: string | null;
}

export const NO_FILTER: ContactFilter = { query: "", groupId: null, orgId: null, tag: null };

function haystack(c: Contact): string {
  return foldText(
    [
      c.name,
      c.descriptor,
      c.firstName,
      c.lastName,
      c.title,
      c.location,
      c.metAt,
      c.metContext,
      c.summary,
      c.email,
      ...c.tags,
      ...c.affiliations.map((a) => `${a.orgName} ${a.role ?? ""}`),
    ]
      .filter(Boolean)
      .join(" "),
  );
}

/** Chaque mot de la requête doit apparaître (nom, poste, organisations, tags, rencontre…). */
export function matchesQuery(c: Contact, query: string): boolean {
  const words = foldText(query.trim()).split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const h = haystack(c);
  return words.every((w) => h.includes(w));
}

export function applyFilter(contacts: Contact[], f: ContactFilter): Contact[] {
  return contacts.filter(
    (c) =>
      (!f.groupId || c.groupIds.includes(f.groupId)) &&
      (!f.orgId || c.affiliations.some((a) => a.orgId === f.orgId)) &&
      (!f.tag || c.tags.includes(f.tag)) &&
      matchesQuery(c, f.query),
  );
}

export function sortContacts(contacts: Contact[], sort: ContactSort, todayIso: string): Contact[] {
  const byName = (a: Contact, b: Contact) => a.name.localeCompare(b.name, "fr", { sensitivity: "base" });
  const days = (c: Contact) => daysSinceContact(c, todayIso);
  const list = [...contacts];
  if (sort === "name") return list.sort(byName);
  if (sort === "cold") {
    // Les plus anciens échanges d'abord ; jamais contactés ensuite (rien à réchauffer de daté).
    return list.sort((a, b) => {
      const da = days(a);
      const db = days(b);
      if (da === null || db === null) return (da === null ? 1 : 0) - (db === null ? 1 : 0) || byName(a, b);
      return db - da || byName(a, b);
    });
  }
  return list.sort((a, b) => {
    const da = days(a);
    const db = days(b);
    if (da === null || db === null) return (da === null ? 1 : 0) - (db === null ? 1 : 0) || byName(a, b);
    return da - db || byName(a, b);
  });
}

/* ------------------------------------------------------------------ */
/* Facettes                                                           */
/* ------------------------------------------------------------------ */

export interface Facet {
  id: string;
  label: string;
  count: number;
}

/** Tags par fréquence décroissante (puis alphabétique). */
export function tagFacets(contacts: Contact[]): Facet[] {
  const n = new Map<string, number>();
  for (const c of contacts) for (const t of c.tags) n.set(t, (n.get(t) ?? 0) + 1);
  return [...n.entries()]
    .map(([id, count]) => ({ id, label: id, count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, "fr"));
}

/** Organisations liées à au moins un contact (tout type de lien), les plus peuplées d'abord. */
export function orgFacets(contacts: Contact[]): Facet[] {
  const n = new Map<string, Facet>();
  for (const c of contacts) {
    const seen = new Set<string>();
    for (const a of c.affiliations) {
      if (seen.has(a.orgId)) continue;
      seen.add(a.orgId);
      const f = n.get(a.orgId) ?? { id: a.orgId, label: a.orgName, count: 0 };
      f.count += 1;
      n.set(a.orgId, f);
    }
  }
  return [...n.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, "fr"));
}

/** Affiliations d'un contact, triées pour l'affichage. */
export function orderedAffiliations(c: Contact) {
  return sortAffiliations(c.affiliations);
}

/** Slug d'un nouveau contact : ascii, tirets, unique parmi `taken`. */
export function slugFor(base: string, taken: Set<string>): string {
  const root =
    base
      .normalize("NFD")
      .replace(/\p{M}+/gu, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "contact";
  if (!taken.has(root)) return root;
  for (let i = 2; ; i++) {
    const s = `${root}-${i}`;
    if (!taken.has(s)) return s;
  }
}
