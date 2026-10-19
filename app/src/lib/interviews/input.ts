/**
 * Ce que le serveur accepte d'un formulaire des Entretiens — pur. Le navigateur n'est jamais
 * cru : chaque champ est nettoyé et borné ici, avec les mêmes limites que la base (142), et une
 * erreur dit quoi corriger, dans les mots de l'écran (`docs/entretiens/COPY.md`).
 */
import {
  DEFAULT_KIND,
  isDifficulty,
  isKind,
  isOutcome,
  isTestStatus,
  isWebUrl,
  type AttemptStatus,
  type ExerciseFields,
  type InterviewFields,
  type TestResult,
} from "./model";

export type Parsed<T, K extends string = string> = { ok: true; value: T } | { ok: false; errors: Partial<Record<K, string>> };

type Raw = Record<string, unknown>;
const raw = (v: unknown): Raw => (v && typeof v === "object" ? (v as Raw) : {});

/** Un texte d'une ligne : espaces resserrés, vide → null, borné. */
function line(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null;
  const t = v.replace(/\s+/g, " ").trim();
  return t ? t.slice(0, max) : null;
}

/** Un texte libre : bords nettoyés, vide → null, borné. */
export function prose(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t ? t.slice(0, max) : null;
}

/** Du code : l'indentation est gardée, seules les lignes vides de la fin partent ; vide → null. */
export function code(v: unknown, max: number): string | null {
  if (typeof v !== "string" || !v.trim()) return null;
  return `${v.replace(/\s+$/, "").slice(0, max)}\n`;
}

/** Une liste saisie une ligne par entrée (ou déjà en tableau). */
function entries(v: unknown): string[] {
  const all = Array.isArray(v) ? v : typeof v === "string" ? v.split("\n") : [];
  return all.flatMap((x) => {
    const t = typeof x === "string" ? x.trim().slice(0, 2000) : "";
    return t ? [t] : [];
  }).slice(0, 60);
}

/** Entier dans [min, max] ; vide → null ; hors bornes → NaN (l'appelant le dit). */
function int(v: unknown, min: number, max: number): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(String(v).trim());
  return Number.isInteger(n) && n >= min && n <= max ? n : Number.NaN;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function parseInterviewInput(input: unknown): Parsed<InterviewFields, keyof InterviewFields> {
  const r = raw(input);
  const errors: Partial<Record<keyof InterviewFields, string>> = {};
  const company = line(r.company, 200);
  if (!company) errors.company = "Indique l'entreprise.";
  const heldOn = typeof r.heldOn === "string" && DATE.test(r.heldOn) && !Number.isNaN(Date.parse(r.heldOn)) ? r.heldOn : null;
  if (!heldOn) errors.heldOn = "Choisis une date.";
  const durationMinutes = int(r.durationMinutes, 1, 1440);
  if (Number.isNaN(durationMinutes)) errors.durationMinutes = "La durée va de 1 à 1 440 minutes.";
  if (!company || !heldOn || Number.isNaN(durationMinutes)) return { ok: false, errors };
  return {
    ok: true,
    value: {
      company,
      role: line(r.role, 200),
      title: line(r.title, 200),
      kind: isKind(r.kind) ? r.kind : DEFAULT_KIND,
      heldOn,
      platform: line(r.platform, 120),
      language: line(r.language, 60),
      durationMinutes,
      outcome: isOutcome(r.outcome) ? r.outcome : "pending",
      notes: prose(r.notes, 20000),
    },
  };
}

export type ExerciseInput = ExerciseFields & { timeLimitMinutes: number | null };

export function parseExerciseInput(input: unknown): Parsed<ExerciseInput, keyof ExerciseInput> {
  const r = raw(input);
  const title = line(r.title, 200);
  const timeLimitMinutes = int(r.timeLimitMinutes, 1, 600);
  const errors: Partial<Record<keyof ExerciseInput, string>> = {};
  if (!title) errors.title = "Donne un titre à l'exercice.";
  if (Number.isNaN(timeLimitMinutes)) errors.timeLimitMinutes = "Le temps va de 1 à 600 minutes.";
  if (!title || Number.isNaN(timeLimitMinutes)) return { ok: false, errors };
  return {
    ok: true,
    value: {
      title,
      difficulty: isDifficulty(r.difficulty) ? r.difficulty : null,
      format: line(r.format, 80),
      summary: prose(r.summary, 1000),
      statement: prose(r.statement, 50000),
      rules: entries(r.rules),
      pitfalls: entries(r.pitfalls),
      toPractice: entries(r.toPractice),
      signature: line(r.signature, 500),
      starterCode: code(r.starterCode, 50000),
      oralPrompt: prose(r.oralPrompt, 2000),
      timeLimitMinutes,
    },
  };
}

export interface ResourceInput {
  title: string;
  url: string;
  note: string | null;
}

export function parseResourceInput(input: unknown): Parsed<ResourceInput, keyof ResourceInput> {
  const r = raw(input);
  const url = typeof r.url === "string" ? r.url.trim() : "";
  if (!isWebUrl(url)) return { ok: false, errors: { url: "L'adresse doit commencer par https:// ou http://." } };
  return { ok: true, value: { title: line(r.title, 200) ?? url.replace(/^https?:\/\//, "").slice(0, 200), url, note: prose(r.note, 1000) } };
}

export interface AnswerInput {
  label: string | null;
  code: string;
  note: string | null;
}

export function parseAnswerInput(input: unknown): Parsed<AnswerInput, keyof AnswerInput> {
  const r = raw(input);
  const answer = typeof r.code === "string" && r.code.trim() ? r.code.replace(/\s+$/, "").slice(0, 100000) : null;
  if (!answer) return { ok: false, errors: { code: "Colle le code de ta réponse." } };
  return { ok: true, value: { label: line(r.label, 200), code: answer, note: prose(r.note, 2000) } };
}

export interface AttemptInput {
  startedAt: string;
  finishedAt: string;
  elapsedSeconds: number;
  timeLimitSeconds: number | null;
  code: string;
  tests: string | null;
  status: AttemptStatus;
  passed: number;
  failed: number;
  output: string | null;
  results: TestResult[];
}

function iso(v: unknown): string | null {
  return typeof v === "string" && v.length <= 40 && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : null;
}

function results(v: unknown): TestResult[] {
  if (!Array.isArray(v)) return [];
  return v.flatMap((x): TestResult[] => {
    const t = raw(x);
    if (typeof t.name !== "string" || !isTestStatus(t.status)) return [];
    return [{ name: t.name.slice(0, 200), status: t.status, message: typeof t.message === "string" ? t.message.slice(0, 2000) : null }];
  }).slice(0, 200);
}

/**
 * Un essai à enregistrer. Le verdict se recompte des résultats (le navigateur ne fait que les
 * transmettre) ; seuls « error » et « timeout », qui n'ont pas de résultats, sont repris tels quels.
 */
export function parseAttemptInput(input: unknown): Parsed<AttemptInput, "attempt"> {
  const r = raw(input);
  const startedAt = iso(r.startedAt);
  const finishedAt = iso(r.finishedAt);
  const source = typeof r.code === "string" ? r.code.slice(0, 100000) : null;
  if (!startedAt || !finishedAt || finishedAt < startedAt || source === null) {
    return { ok: false, errors: { attempt: "L'essai n'a pas pu être enregistré. Réessaie." } };
  }
  const list = results(r.results);
  const passed = list.filter((t) => t.status === "passed").length;
  const status: AttemptStatus = r.status === "error" || r.status === "timeout"
    ? r.status
    : list.length === 0 ? "no_tests" : passed === list.length ? "passed" : "failed";
  const limit = int(r.timeLimitSeconds, 60, 36000);
  return {
    ok: true,
    value: {
      startedAt,
      finishedAt,
      elapsedSeconds: Math.min(86400, Math.round((Date.parse(finishedAt) - Date.parse(startedAt)) / 1000)),
      timeLimitSeconds: limit === null || Number.isNaN(limit) ? null : limit,
      code: source,
      tests: typeof r.tests === "string" && r.tests.trim() ? r.tests.slice(0, 50000) : null,
      status,
      passed,
      failed: list.length - passed,
      output: typeof r.output === "string" && r.output ? r.output.slice(0, 20000) : null,
      results: list,
    },
  };
}
