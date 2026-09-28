/**
 * Liens contact ↔ organisation : libellés et phrase réseau d'une offre.
 *
 * « Paul — y a fait son stage (2025), rencontré·e au forum EPFL » : ce que la
 * fiche d'offre, la fiche contact et Aujourd'hui disent d'un lien. Le type
 * vient de la base (migration 023) ; ici, seulement la mise en mots.
 */
import { dayDiff, monthYear } from "./dates";
import type { Affiliation, OrgKind, RelationKind } from "./types";

/** Libellé d'un type de lien (sélecteur, puce). */
export const RELATION_LABELS: Record<RelationKind, string> = {
  current: "Y travaille",
  intern: "Stage",
  past: "Y a travaillé",
  knows_someone: "Connaît quelqu'un",
};

/** Libellé selon l'organisation : on étudie dans une école, on est membre d'un club. */
export function relationLabel(r: RelationKind, orgKind: OrgKind = "entreprise"): string {
  if (orgKind === "école" && (r === "current" || r === "past")) return r === "current" ? "Y étudie" : "Y a étudié";
  if ((orgKind === "club" || orgKind === "event") && (r === "current" || r === "past")) return r === "current" ? "Membre" : "Ancien membre";
  return RELATION_LABELS[r];
}

/** Ordre d'affichage : postes actuels, stages, anciens postes, contacts indirects. */
export const RELATION_ORDER: Record<RelationKind, number> = { current: 0, intern: 1, past: 2, knows_someone: 3 };

type Period = Pick<Affiliation, "startDate" | "endDate">;

/**
 * Période lisible : « 2025 », « juin – août 2025 », « 2021 – 2024 »,
 * « depuis sept. 2025 », « jusqu'en 2024 » ; null si aucune date.
 */
export function periodLabel(p: Period): string | null {
  const { startDate: s, endDate: e } = p;
  if (s && e) {
    const a = monthYear(s);
    const b = monthYear(e);
    if (a === b) return a;
    const monthLevel = !/^\d{4}$/.test(a) && !/^\d{4}$/.test(b);
    if (monthLevel && s.slice(0, 4) === e.slice(0, 4)) return `${a.replace(/ \d{4}$/, "")} – ${b}`;
    return `${a} – ${b}`;
  }
  if (s) return `depuis ${monthYear(s)}`;
  if (e) return `jusqu'en ${monthYear(e)}`;
  return null;
}

/** Un stage est en cours tant que sa fin n'est pas passée (ou inconnue sans début ancien). */
export function internOngoing(p: Period, todayIso: string): boolean {
  if (p.endDate) return dayDiff(todayIso, p.endDate) >= 0;
  return false;
}

/** « y travaille (Trader) », « y a fait son stage (2025) », « y a travaillé (2021 – 2024) », « connaît quelqu'un là-bas ». */
export function relationPhrase(
  a: Pick<Affiliation, "relation" | "role" | "startDate" | "endDate"> & { orgKind?: OrgKind },
  todayIso: string,
): string {
  const period = periodLabel(a);
  const school = a.orgKind === "école";
  const club = a.orgKind === "club" || a.orgKind === "event";
  switch (a.relation) {
    case "current":
      if (school) return a.role ? `y étudie (${a.role})` : "y étudie";
      if (club) return a.role ? `membre (${a.role})` : "membre";
      return a.role ? `y travaille (${a.role})` : "y travaille";
    case "intern":
      if (internOngoing(a, todayIso)) return period ? `y fait son stage (${period})` : "y fait son stage";
      return period ? `y a fait son stage (${period})` : "y a fait son stage";
    case "past": {
      const verb = school ? "y a étudié" : club ? "ancien membre" : "y a travaillé";
      return period ? `${verb} (${period})` : verb;
    }
    case "knows_someone":
      return "connaît quelqu'un là-bas";
  }
}

const MET_PREPOSITION = /^(au|aux|à|a|en|lors|pendant|chez|sur|dans|via|par|pour)\b/i;

/**
 * « rencontré·e au ski » (le lieu commence par une préposition), sinon
 * « rencontré·e : interview SHS à l'EPFL » ; null si rien n'est connu.
 */
export function metPhrase(c: { metAt: string | null; metContext: string | null }): string | null {
  const where = (c.metAt ?? c.metContext ?? "").trim();
  if (!where) return null;
  if (MET_PREPOSITION.test(where)) return `rencontré·e ${where.charAt(0).toLowerCase()}${where.slice(1)}`;
  return `rencontré·e : ${where}`;
}

/** « Paul — y a fait son stage (2025), rencontré·e au forum EPFL ». */
export function networkLine(
  c: { name: string; metAt: string | null; metContext: string | null },
  a: Pick<Affiliation, "relation" | "role" | "startDate" | "endDate"> & { orgKind?: OrgKind },
  todayIso: string,
): string {
  const met = metPhrase(c);
  return `${c.name} — ${relationPhrase(a, todayIso)}${met ? `, ${met}` : ""}`;
}

/** Liens triés : actuels, stages, anciens, indirects ; le poste principal d'abord. */
export function sortAffiliations<T extends Pick<Affiliation, "relation" | "isPrimary" | "orgName">>(list: T[]): T[] {
  return [...list].sort(
    (x, y) =>
      RELATION_ORDER[x.relation] - RELATION_ORDER[y.relation] ||
      Number(y.isPrimary) - Number(x.isPrimary) ||
      x.orgName.localeCompare(y.orgName, "fr"),
  );
}

/** Le lien qui résume le contact : poste actuel principal, sinon actuel, sinon stage en cours. */
export function headlineAffiliation<T extends Affiliation>(list: T[], todayIso: string): T | null {
  const current = list.filter((a) => a.relation === "current");
  return (
    current.find((a) => a.isPrimary) ??
    current[0] ??
    list.find((a) => a.relation === "intern" && internOngoing(a, todayIso)) ??
    null
  );
}
