/**
 * Programmes de recherche (CONTEXT.md) côté app — fonctions PURES.
 *
 * Le catalogue tient ce que la page officielle d'un programme dit, chaque fait avec sa citation
 * vérifiée mot pour mot (`opportunity.requirements.research`, écrit par
 * `scraper/research_programs.py`) : date limite, dates, financement, dossier académique,
 * conditions d'éligibilité. L'éligibilité pour le compte est calculée par le scraper
 * (`scoring/eligibility.py`) et lue dans sa lecture (`fit_verdict`, `fit_gaps`) ; ici, on ne
 * fait que la dire, ranger la page Labos et nettoyer ce que le compte déclare de ses études.
 * Rien n'est déduit : un fait absent reste absent.
 */
import type { Eligibility, FitLevel } from "./eligibility";
import INSTITUTIONS_COPY from "./fixtures/research-institutions.json";
import type { Opportunity, Studies } from "./types";

export type Funding = "paid" | "stipend" | "unpaid";
export type AcademicKind = "recommendation_letters" | "statement" | "transcript" | "supervisor" | "cv";

export interface ResearchFacts {
  deadline: { date: string | null; past: string | null; quote: string } | null;
  period: { starts: string | null; ends: string | null; weeks: number | null; quote: string } | null;
  funding: { value: Funding; quote: string } | null;
  academic: { kind: AcademicKind; quote: string }[];
  /** Date de la lecture de la page (ISO), ou null. */
  readAt: string | null;
}

export const FUNDING_LABEL: Record<Funding, string> = { paid: "Payé", stipend: "Allocation", unpaid: "Non payé" };

export const ACADEMIC_LABEL: Record<AcademicKind, string> = {
  recommendation_letters: "Lettres de recommandation",
  statement: "Lettre de motivation (statement)",
  transcript: "Relevé de notes",
  supervisor: "Accord d'un encadrant",
  cv: "CV",
};

/** Le verdict d'éligibilité d'un programme de recherche, sous les colonnes `fit_verdict`. */
export const RESEARCH_VERDICT_LABEL: Record<FitLevel, string> = { ok: "Éligible", a_risque: "À vérifier", hors_cible: "Non éligible" };

const text = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const isoDay = (v: unknown): string | null => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

/** `opportunity.requirements` → les faits du programme, ou null s'il n'a jamais été lu. */
export function parseResearch(requirements: unknown): ResearchFacts | null {
  const research = obj(obj(requirements)?.research);
  if (!research) return null;
  const dl = obj(research.deadline);
  const pd = obj(research.period);
  const fd = obj(research.funding);
  const funding = fd && text(fd.value) in FUNDING_LABEL && text(fd.quote) ? { value: text(fd.value) as Funding, quote: text(fd.quote) } : null;
  const academic = (Array.isArray(research.academic) ? research.academic : []).flatMap((raw) => {
    const a = obj(raw);
    const kind = text(a?.kind);
    return a && kind in ACADEMIC_LABEL && text(a.quote) ? [{ kind: kind as AcademicKind, quote: text(a.quote) }] : [];
  });
  return {
    deadline: dl && text(dl.quote) ? { date: isoDay(dl.date), past: isoDay(dl.past), quote: text(dl.quote) } : null,
    period:
      pd && text(pd.quote)
        ? { starts: isoDay(pd.starts), ends: isoDay(pd.ends), weeks: typeof pd.weeks === "number" ? pd.weeks : null, quote: text(pd.quote) }
        : null,
    funding,
    academic,
    readAt: text(research.read_at) || null,
  };
}

const DAY_MS = 86_400_000;
const DAY = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

function daysBetween(fromDay: string, toDay: string): number {
  return Math.round((Date.parse(`${toDay}T00:00:00Z`) - Date.parse(`${fromDay}T00:00:00Z`)) / DAY_MS);
}

/** « 15 janv. 2027 » */
export function formatDay(day: string): string {
  return DAY.format(new Date(`${day}T00:00:00Z`));
}

/**
 * La date limite telle qu'on la dit : celle du catalogue (`deadline`, lue par le code dans sa
 * citation), sinon pourquoi il n'y en a pas — édition passée, date à vérifier, non publiée.
 */
export function deadlineLine(deadline: string | null, facts: ResearchFacts | null, today: string): string {
  if (deadline) {
    const left = daysBetween(today, deadline);
    if (left < 0) return `${formatDay(deadline)} · close`;
    return `${formatDay(deadline)} · ${left === 0 ? "aujourd'hui" : `dans ${left} j`}`;
  }
  if (!facts) return "Date à vérifier sur la page officielle";
  const past = facts.deadline?.past;
  if (past) return `Close depuis le ${formatDay(past)} · prochaine date pas encore publiée`;
  if (facts.deadline) return "Date à vérifier sur la page";
  return "Non publiée";
}

/** Un programme tel que la page Labos le montre : l'offre, ses faits, l'éligibilité du compte. */
export interface ProgramView {
  opportunity: Opportunity;
  facts: ResearchFacts | null;
  eligibility: Eligibility | null;
}

/** La phrase courte de l'éligibilité dans une liste : le premier écart qui compte. */
export function eligibilityLine(e: Eligibility | null): string {
  if (!e) return "Pas encore jugée";
  const first = e.gaps.find((g) => g.level === "hors_cible") ?? e.gaps.find((g) => g.level === "a_risque");
  if (first) return first.level === "a_risque" && first.note ? `${first.requirement} — ${first.note}` : first.requirement;
  return "Ouvert à ton profil d'après la page";
}

export interface ProgramRow {
  id: string;
  /** `fit_verdict` du compte : ok / a_risque / hors_cible, ou null (pas encore jugé). */
  verdict: string | null;
  deadline: string | null;
  score: number | null;
}

export type ProgramSort = "deadline" | "score";

/**
 * La page Labos : par date limite (la plus proche d'abord ; inconnue, puis passée, à la fin) ou
 * par note. « Éligibles seulement » ne garde que ce que la page ouvre au profil du compte.
 * Rien n'est caché d'office : un programme non éligible reste dans la liste par défaut.
 */
export function shownPrograms<T extends ProgramRow>(rows: readonly T[], opts: { sort: ProgramSort; eligibleOnly: boolean }, today: string): T[] {
  const kept = opts.eligibleOnly ? rows.filter((r) => r.verdict === "ok") : [...rows];
  const rank = (r: T): [number, string] => {
    if (!r.deadline) return [1, ""];
    return r.deadline >= today ? [0, r.deadline] : [2, r.deadline];
  };
  return kept.sort((a, b) => {
    if (opts.sort === "score") return (b.score ?? -1) - (a.score ?? -1) || a.id.localeCompare(b.id);
    const [ra, da] = rank(a);
    const [rb, db] = rank(b);
    return ra - rb || da.localeCompare(db) || (b.score ?? -1) - (a.score ?? -1) || a.id.localeCompare(b.id);
  });
}

/* ------------------------------------------------------------------ */
/* Ce que le compte déclare de ses études (migration 192)              */
/* ------------------------------------------------------------------ */

export const SCHOOL_MAX = 160;
export const CITIZENSHIPS_MAX = 5;
export const STUDY_YEARS = [1, 2, 3, 4, 5, 6, 7, 8] as const;

export function cleanSchool(raw: string): string {
  return raw.split(/\s+/).filter(Boolean).join(" ").slice(0, SCHOOL_MAX);
}

/** Des codes de pays (ISO-2), en majuscules, sans doublon, cinq au plus — la base refuse le reste. */
export function cleanCitizenships(codes: readonly string[]): string[] {
  const out: string[] = [];
  for (const raw of codes) {
    const code = String(raw).trim().toUpperCase();
    if (/^[A-Z]{2}$/.test(code) && !out.includes(code)) out.push(code);
    if (out.length === CITIZENSHIPS_MAX) break;
  }
  return out;
}

export function cleanStudyYear(year: number | null | undefined): number | null {
  return typeof year === "number" && Number.isInteger(year) && year >= 1 && year <= 8 ? year : null;
}

export function cleanGraduationYear(year: number | null | undefined): number | null {
  return typeof year === "number" && Number.isInteger(year) && year >= 2020 && year <= 2100
    ? year
    : null;
}

export function cleanCountry(code: string | null | undefined): string | null {
  const c = String(code ?? "").trim().toUpperCase();
  return /^[A-Z]{2}$/.test(c) ? c : null;
}

/** Vrai si le changement d'études change une éligibilité (job `rerank`) : l'ordre ne compte pas. */
export function studiesChanged(prev: Studies, next: Studies): boolean {
  const a = cleanCitizenships(prev.citizenships);
  const b = cleanCitizenships(next.citizenships);
  return (
    cleanSchool(prev.school).toLowerCase() !== cleanSchool(next.school).toLowerCase() ||
    cleanCountry(prev.schoolCountry) !== cleanCountry(next.schoolCountry) ||
    cleanStudyYear(prev.studyYear) !== cleanStudyYear(next.studyYear) ||
    cleanGraduationYear(prev.graduationYear) !== cleanGraduationYear(next.graduationYear) ||
    a.length !== b.length ||
    a.some((c) => !b.includes(c))
  );
}

/** Ce qui manque au profil pour que l'éligibilité se lise sans « à vérifier » de son fait. */
export function studiesMissing(s: Studies): string[] {
  return [
    s.school.trim() ? null : "ton école",
    s.schoolCountry ? null : "ton pays d'inscription",
    s.citizenships.length ? null : "ta nationalité",
    s.studyYear ? null : "ton année d'études",
  ].filter((x): x is string => x !== null);
}

/** Complète uniquement les faits explicitement écrits dans l'intitulé du profil. */
export function studiesWithHeadline(s: Studies, headline: string): Studies {
  const normalized = normName(headline);
  const institution = INSTITUTIONS.find((item) =>
    [item.name, ...item.aliases].some((name) => {
      const needle = normName(name);
      return needle.length > 1 && (` ${normalized} `).includes(` ${needle} `);
    }),
  );
  const ba = headline.match(/\bBA\s*([1-8])\b/i);
  return {
    ...s,
    school: s.school.trim() || institution?.name || "",
    schoolCountry: s.schoolCountry || institution?.country || null,
    studyYear: s.studyYear || (ba ? Number(ba[1]) : null),
  };
}

/** « 1re année », « 2e année » */
export function yearLabel(year: number): string {
  return year === 1 ? "1re année" : `${year}e année`;
}

/* ------------------------------------------------------------------ */
/* Établissements du registre (copie : fixtures/research-institutions) */
/* ------------------------------------------------------------------ */

export interface Institution {
  id: string;
  name: string;
  aliases: string[];
  country: string;
}

export const INSTITUTIONS: readonly Institution[] = (INSTITUTIONS_COPY as { institutions: Institution[] }).institutions;

/** Miroir de `scoring/eligibility.norm_name` : sans casse, accents, ponctuation ni espaces en trop. */
export function normName(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[^\x00-\x7f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** L'établissement du registre que désigne l'école déclarée, par égalité de nom ; sinon null. */
export function recognizeSchool(school: string, institutions: readonly Institution[] = INSTITUTIONS): Institution | null {
  const key = normName(school);
  if (!key) return null;
  return institutions.find((i) => [i.name, ...i.aliases].some((n) => normName(n) === key)) ?? null;
}
