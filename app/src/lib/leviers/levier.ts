/**
 * Levier (migration 185, glossaire CONTEXT.md) : ce que la personne fait, en dehors de ses
 * candidatures, pour renforcer son dossier — une compétition, un projet de recherche, la
 * préparation d'un test en ligne, un projet perso, une certification ou un cours. Module pur :
 * le type, sa forme en base, ce qui se dit de lui, et l'ordre de la page.
 */
import { daysBetween } from "../dashboard";
import { fold, isWebLink } from "../agenda/text";

export type LevierKind = "competition" | "research" | "test_prep" | "project" | "course";
export type LevierStatus = "todo" | "doing" | "done" | "dropped";

export const LEVIER_KINDS: LevierKind[] = ["competition", "research", "test_prep", "project", "course"];
export const LEVIER_STATUSES: LevierStatus[] = ["todo", "doing", "done", "dropped"];

export const KIND_LABEL: Record<LevierKind, string> = {
  competition: "Compétition",
  research: "Projet de recherche",
  test_prep: "Préparation de test",
  project: "Projet perso",
  course: "Certification ou cours",
};

export const STATUS_LABEL: Record<LevierStatus, string> = {
  todo: "Pas commencé",
  doing: "En cours",
  done: "Fait",
  dropped: "Abandonné",
};

/** L'ordre de la page : ce qui avance d'abord, puis ce qui attend, puis le reste. */
export const GROUP_ORDER: LevierStatus[] = ["doing", "todo", "done", "dropped"];

export const GROUP_LABEL: Record<LevierStatus, string> = {
  doing: "En cours",
  todo: "Pas commencés",
  done: "Faits",
  dropped: "Abandonnés",
};

export interface Levier {
  id: string;
  kind: LevierKind;
  title: string;
  status: LevierStatus;
  /** Jour de la prochaine échéance (AAAA-MM-JJ), dans le fuseau du compte. */
  nextDay: string | null;
  /** Ce qu'il y a à faire ce jour-là (« fin du round 2 »). */
  nextWhat: string | null;
  /** L'offre du catalogue que le levier EST (un hackathon ajouté depuis sa fiche). */
  opportunityId: string | null;
  /** Ou l'entretien qu'il prépare (page Entretiens). Un lien Kairo au plus. */
  interviewId: string | null;
  link: string | null;
  note: string | null;
  /** « Sert pour » : des entreprises (leur nom). */
  forCompanies: string[];
  /** « Sert pour » : des candidatures du compte. */
  forApplications: string[];
  /** La suggestion d'où il vient (`suggestions.ts`), une fois par compte. */
  suggestion: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Ce qu'on écrit (l'identifiant et les dates de la ligne viennent de l'app et de la base). */
export type LevierDraft = Omit<Levier, "id" | "createdAt" | "updatedAt">;

/** Un levier qui commence : pas commencé, sans échéance ni lien. */
export function newDraft(kind: LevierKind, title: string): LevierDraft {
  return {
    kind,
    title,
    status: "todo",
    nextDay: null,
    nextWhat: null,
    opportunityId: null,
    interviewId: null,
    link: null,
    note: null,
    forCompanies: [],
    forApplications: [],
    suggestion: null,
  };
}

export const TITLE_MAX = 200;
export const WHAT_MAX = 200;
export const NOTE_MAX = 2000;
export const LINK_MAX = 2000;
/** Entreprises ou candidatures au plus dans « sert pour » (chacune). */
export const FOR_MAX = 20;
/** Leviers au plus par compte (garde-fou de la base). */
export const LEVIERS_MAX = 200;

/** Ligne de `public.levier` telle que PostgREST la rend. */
export interface LevierRow {
  id: string;
  kind: string;
  title: string;
  status: string;
  next_day: string | null;
  next_what: string | null;
  opportunity_id: string | null;
  interview_id: string | null;
  link: string | null;
  note: string | null;
  for_companies: string[] | null;
  for_applications: string[] | null;
  suggestion: string | null;
  created_at: string;
  updated_at: string;
}

export const LEVIER_COLUMNS =
  "id, kind, title, status, next_day, next_what, opportunity_id, interview_id, link, note, for_companies, for_applications, suggestion, created_at, updated_at";

const oneOf = <T extends string>(v: string, all: readonly T[], fallback: T): T => ((all as readonly string[]).includes(v) ? (v as T) : fallback);

export function fromRow(r: LevierRow): Levier {
  return {
    id: r.id,
    kind: oneOf(r.kind, LEVIER_KINDS, "project"),
    title: r.title,
    status: oneOf(r.status, LEVIER_STATUSES, "todo"),
    nextDay: r.next_day,
    nextWhat: r.next_what,
    opportunityId: r.opportunity_id,
    interviewId: r.interview_id,
    link: r.link,
    note: r.note,
    forCompanies: r.for_companies ?? [],
    forApplications: r.for_applications ?? [],
    suggestion: r.suggestion,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

const text = (s: string | null, max: number): string | null => (s?.trim() ? s.trim().slice(0, max) : null);

export function toRow(d: LevierDraft): Omit<LevierRow, "id" | "created_at" | "updated_at"> {
  return {
    kind: d.kind,
    title: d.title.trim().slice(0, TITLE_MAX),
    status: d.status,
    next_day: d.nextDay,
    next_what: text(d.nextWhat, WHAT_MAX),
    opportunity_id: d.opportunityId,
    interview_id: d.opportunityId ? null : d.interviewId,
    link: isWebLink(d.link) ? d.link : null,
    note: text(d.note, NOTE_MAX),
    for_companies: companyList(d.forCompanies),
    for_applications: [...new Set(d.forApplications)].slice(0, FOR_MAX),
    suggestion: d.suggestion,
  };
}

/** Les entreprises du « sert pour » : rognées, sans doublon (casse et accents ignorés), 20 au plus. */
export function companyList(names: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of names) {
    const name = raw.trim().slice(0, TITLE_MAX);
    const key = fold(name);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(name);
  }
  return out.slice(0, FOR_MAX);
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Un jour AAAA-MM-JJ qui existe. */
export function isDay(s: string): boolean {
  // (`Date.parse` accepte un 31 février en le reportant au mois suivant : on relit le jour obtenu.)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const t = Date.parse(`${s}T00:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === s;
}
const SUGGESTION_RE = /^[a-z0-9][a-z0-9-]{0,59}$/;

/** Ce que la base refuserait, dit avant l'écriture et dans les mots de la page. */
export function levierProblem(l: Pick<Levier, "id"> & LevierDraft): string | null {
  if (!UUID_RE.test(l.id)) return "Levier introuvable.";
  if (!LEVIER_KINDS.includes(l.kind)) return "Type de levier inconnu.";
  if (!LEVIER_STATUSES.includes(l.status)) return "État inconnu.";
  const title = l.title.trim();
  if (!title) return "Donne un titre au levier.";
  if (title.length > TITLE_MAX) return `Le titre fait ${TITLE_MAX} caractères au plus.`;
  if (l.nextDay !== null && !isDay(l.nextDay)) return "Date invalide.";
  if (l.nextWhat !== null && l.nextWhat.trim().length > WHAT_MAX) return `L'échéance se décrit en ${WHAT_MAX} caractères au plus.`;
  if (l.link && !(isWebLink(l.link) && l.link.length <= LINK_MAX)) return "Lien invalide : l'adresse commence par https://.";
  if (l.note !== null && l.note.trim().length > NOTE_MAX) return `La note fait ${NOTE_MAX} caractères au plus.`;
  for (const id of [l.opportunityId, l.interviewId]) if (id !== null && !UUID_RE.test(id)) return "Lien Kairo introuvable.";
  if (l.forCompanies.length > FOR_MAX || l.forApplications.length > FOR_MAX) return `« Sert pour » compte ${FOR_MAX} entreprises et ${FOR_MAX} candidatures au plus.`;
  if (l.forApplications.some((id) => !UUID_RE.test(id))) return "Candidature introuvable.";
  if (l.suggestion !== null && !SUGGESTION_RE.test(l.suggestion)) return "Suggestion inconnue.";
  return null;
}

/** L'adresse d'un levier : la page Leviers, ce levier déplié (Aujourd'hui, Échéances, la fiche). */
export function levierHref(id: string): string {
  return `/leviers?levier=${encodeURIComponent(id)}`;
}

/** Pas commencé ou en cours : ses échéances comptent (agenda, Aujourd'hui). */
export function isOpen(l: Pick<Levier, "status">): boolean {
  return l.status === "todo" || l.status === "doing";
}

/** Par prochaine échéance (les sans-date à la fin), puis par titre. */
export function compareLeviers(a: Levier, b: Levier): number {
  if (a.nextDay !== b.nextDay) return a.nextDay === null ? 1 : b.nextDay === null ? -1 : a.nextDay.localeCompare(b.nextDay);
  return a.title.localeCompare(b.title, "fr");
}

/** Les groupes de la page, dans l'ordre ; un groupe vide n'y est pas. */
export function groupLeviers(list: readonly Levier[]): { status: LevierStatus; label: string; items: Levier[] }[] {
  return GROUP_ORDER.map((status) => ({ status, label: GROUP_LABEL[status], items: list.filter((l) => l.status === status).sort(compareLeviers) })).filter((g) => g.items.length > 0);
}

/**
 * Ce que dit la date d'une échéance ouverte (couleur = information) : passée, dans 3 jours ou
 * moins, dans 7 jours ou moins — sinon rien. Fait ou abandonné : rien.
 */
export function deadlineTone(l: Pick<Levier, "status" | "nextDay">, today: string): "late" | "soon" | "near" | null {
  if (!l.nextDay || !isOpen(l)) return null;
  const d = daysBetween(today, l.nextDay);
  return d < 0 ? "late" : d <= 3 ? "soon" : d <= 7 ? "near" : null;
}

/** « aujourd'hui », « demain », « dans 5 j », « il y a 2 j » — pour une échéance ouverte. */
export function relativeDay(day: string, today: string): string {
  const d = daysBetween(today, day);
  if (d === 0) return "aujourd'hui";
  if (d === 1) return "demain";
  if (d === -1) return "hier";
  return d > 0 ? `dans ${d} j` : `il y a ${-d} j`;
}

/* ------------------------------------------------------------------ */
/* Depuis une offre du catalogue                                       */
/* ------------------------------------------------------------------ */

/**
 * Les offres de l'espace Programmes qui SONT un levier : un hackathon est une compétition.
 * Bourses, conférences, programmes d'excellence, programmes de recherche d'été (session
 * « recherche ») : des candidatures — un levier peut s'y LIER (« Lié à »), il ne les remplace pas.
 */
const OFFER_KIND_TO_LEVIER: Readonly<Record<string, LevierKind>> = {
  hackathon: "competition",
};

export function levierKindOfOffer(kind: string): LevierKind | null {
  return OFFER_KIND_TO_LEVIER[kind] ?? null;
}

/** Le levier d'une offre, en un clic depuis sa fiche : son titre, son annonce, pas commencé. */
export function draftFromOffer(o: { id: string; title: string; url: string | null; kind: string }): LevierDraft | null {
  const kind = levierKindOfOffer(o.kind);
  if (!kind) return null;
  return {
    ...newDraft(kind, o.title.trim().slice(0, TITLE_MAX) || "Sans titre"),
    opportunityId: o.id,
    link: isWebLink(o.url) && o.url.length <= LINK_MAX ? o.url : null,
  };
}

/** Le levier d'une offre, s'il existe déjà (la fiche dit « Dans tes leviers »). */
export function levierOfOffer(list: readonly Levier[] | null, opportunityId: string): Levier | null {
  return list?.find((l) => l.opportunityId === opportunityId) ?? null;
}
