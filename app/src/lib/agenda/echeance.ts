/**
 * Échéance (migration 160, glossaire CONTEXT.md) : ce que la personne doit faire, ou à quoi elle
 * doit être, et quand. Module pur : le type, sa forme en base, et ce qui se dit d'elle.
 */
import { isWebLink } from "./text";
import type { Precision } from "./when";

export type EcheanceKind = "interview" | "test" | "candidature" | "relance" | "autre";
/** Rendez-vous (commence à) ou à rendre (avant). */
export type Timing = "at" | "before";
export type EcheanceSource = "manual" | "paste" | "email";

export const ECHEANCE_KINDS: EcheanceKind[] = ["interview", "test", "candidature", "relance", "autre"];

export const KIND_LABEL: Record<EcheanceKind, string> = {
  interview: "Entretien",
  test: "Test en ligne",
  candidature: "Date limite",
  relance: "Relance",
  autre: "Autre",
};

/** Le timing d'un type quand rien d'autre n'est dit : on se rend à un entretien, on rend un test. */
export const DEFAULT_TIMING: Record<EcheanceKind, Timing> = {
  interview: "at",
  test: "before",
  candidature: "before",
  relance: "at",
  autre: "at",
};

export interface Echeance {
  id: string;
  kind: EcheanceKind;
  title: string;
  company: string | null;
  applicationId: string | null;
  timing: Timing;
  precision: Precision;
  /** Jour (AAAA-MM-JJ) dans le fuseau du compte. */
  dueDay: string | null;
  /** Instant (ISO) quand l'heure est dite. */
  dueAt: string | null;
  durationMin: number | null;
  /** Jour prévu par la personne (« à faire mercredi »). */
  planDay: string | null;
  platform: string | null;
  language: string | null;
  link: string | null;
  /** Contrainte, créneau conseillé (« idéalement 14h–16h30 »). */
  note: string | null;
  doneAt: string | null;
  source: EcheanceSource;
  sourceKey: string | null;
  /** La citation du texte d'origine (bilan, e-mail). */
  quote: string | null;
  createdAt: string;
}

/** Ce qu'on écrit (l'identifiant et les dates de la ligne viennent de la base). */
export type EcheanceDraft = Omit<Echeance, "id" | "doneAt" | "createdAt">;

export const TITLE_MAX = 200;
export const NOTE_MAX = 500;
export const QUOTE_MAX = 500;

/** Ligne de `public.echeance` telle que PostgREST la rend. */
export interface EcheanceRow {
  id: string;
  kind: string;
  title: string;
  company: string | null;
  application_id: string | null;
  timing: string;
  precision: string;
  due_day: string | null;
  due_at: string | null;
  duration_min: number | null;
  plan_day: string | null;
  platform: string | null;
  language: string | null;
  link: string | null;
  note: string | null;
  done_at: string | null;
  source: string;
  source_key: string | null;
  quote: string | null;
  created_at: string;
}

export const ECHEANCE_COLUMNS =
  "id, kind, title, company, application_id, timing, precision, due_day, due_at, duration_min, plan_day, platform, language, link, note, done_at, source, source_key, quote, created_at";

const oneOf = <T extends string>(v: string, all: readonly T[], fallback: T): T => ((all as readonly string[]).includes(v) ? (v as T) : fallback);

export function fromRow(r: EcheanceRow): Echeance {
  return {
    id: r.id,
    kind: oneOf(r.kind, ECHEANCE_KINDS, "autre"),
    title: r.title,
    company: r.company,
    applicationId: r.application_id,
    timing: oneOf(r.timing, ["at", "before"] as const, "before"),
    precision: oneOf(r.precision, ["time", "day", "approx", "none"] as const, "none"),
    dueDay: r.due_day,
    // La base rend « …+00:00 » : ramené à la forme ISO de l'app, pour comparer à la lettre.
    dueAt: r.due_at ? new Date(r.due_at).toISOString() : null,
    durationMin: r.duration_min,
    planDay: r.plan_day,
    platform: r.platform,
    language: r.language,
    link: r.link,
    note: r.note,
    doneAt: r.done_at,
    source: oneOf(r.source, ["manual", "paste", "email"] as const, "manual"),
    sourceKey: r.source_key,
    quote: r.quote,
    createdAt: r.created_at,
  };
}

export function toRow(d: EcheanceDraft): Omit<EcheanceRow, "id" | "done_at" | "created_at"> {
  return {
    kind: d.kind,
    title: d.title.trim().slice(0, TITLE_MAX),
    company: d.company?.trim() ? d.company.trim().slice(0, TITLE_MAX) : null,
    application_id: d.applicationId,
    timing: d.timing,
    precision: d.precision,
    due_day: d.precision === "none" ? null : d.dueDay,
    due_at: d.precision === "none" || d.precision === "day" ? null : d.dueAt,
    duration_min: d.durationMin,
    plan_day: d.planDay,
    platform: d.platform?.trim() || null,
    language: d.language?.trim() || null,
    link: isWebLink(d.link) ? d.link : null,
    note: d.note?.trim() ? d.note.trim().slice(0, NOTE_MAX) : null,
    source: d.source,
    source_key: d.sourceKey,
    quote: d.quote?.trim() ? d.quote.trim().slice(0, QUOTE_MAX) : null,
  };
}
