/**
 * Entraînement à répétition espacée (Entretiens v2, migration 221 ; glossaire `CONTEXT.md` §
 * Entraînement). Façade typée du moteur de l'app (`generated/training.ts`, `npm run sync:training`,
 * témoin `entrainement.test.mts`) + les lectures du compte :
 *
 * - ses questions (`interview_exercise`, espace posé par la base), leurs compétences, ses
 *   entretiens, ses passages (`training_review`) — sous SON jeton (RLS) ;
 * - les questions VUES EN VRAI du catalogue public (dans le dépôt, sourcées) ;
 * - les firmes visées (candidatures en cours, entretiens à venir) : leurs questions passent d'abord ;
 * - le contexte d'une question : ses projets (Mon CV) et la préparation de la firme.
 *
 * Le jour du moteur est celui de Lausanne (`trainingDay`), pas l'UTC du serveur.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { fromDbError, KairoError } from "../core/errors.js";
import { OPPORTUNITY_VIEW } from "./columns.js";
import * as gen from "./generated/training.js";
import { chaines, jour, MISSING_CODES } from "./lecture.js";

// ------------------------------------------------------------------ types (miroir de app/src/lib/training/)

export type Space = "technique" | "fit" | "code";
export type Grade = 1 | 2 | 3 | 4;
export interface Memory {
  stability: number;
  difficulty: number;
}
export interface LastPassage {
  on: string;
  grade: Grade;
  dueOn: string;
  memory: Memory;
  count: number;
}
export interface TrainingItem {
  key: string;
  space: Space;
  source: "mine" | "catalogue";
  companies: string[];
  skills: string[];
  seenOn: string | null;
  last: LastPassage | null;
}
export type Level = "new" | "learning" | "mastered" | "weak";
export type PickReason = "due" | "new-mine" | "new-real";
export interface Pick {
  item: TrainingItem;
  reason: PickReason;
  remaining: { due: number; new: number };
}
export interface Counts {
  questions: number;
  due: number;
  new: number;
  mastered: number;
  weak: number;
  learning: number;
  nextDueOn: string | null;
}
export interface Standing {
  total: Counts;
  bySpace: Record<Space, Counts>;
  bySkill: (Counts & { skill: string })[];
}
export interface RealQuestion {
  key: string;
  space: Space;
  title: string;
  summary: string;
  skills: string[];
  platform: { label: string; url: string } | null;
  difficulty?: "easy" | "medium" | "hard";
  seenAt: {
    company: string;
    aliases?: string[];
    context?: string;
    source: { label: string; url: string; checkedOn: string; quote: string };
  }[];
}
export interface ReviewRow {
  exerciseId: string | null;
  realKey: string | null;
  grade: Grade;
  reviewedOn: string;
  reviewedAt: string;
  stability: number;
  difficulty: number;
  dueOn: string;
}
export interface PassageRow {
  grade: Grade;
  reviewed_on: string;
  elapsed_days: number;
  stability: number;
  difficulty: number;
  interval_days: number;
  due_on: string;
}

export const SPACES = gen.SPACES as readonly Space[];
export const SPACE_LABELS = gen.SPACE_LABELS as Record<Space, string>;
export const GRADE_LABELS = gen.GRADE_LABELS as Record<Grade, string>;
export const REAL_QUESTIONS = gen.REAL_QUESTIONS as readonly RealQuestion[];
export const trainingDay = gen.trainingDay as (now?: Date) => string;
export const companyMatchKey = gen.companyMatchKey as (name: string) => string;
export const itemState = gen.itemState as (item: TrainingItem, today: string) => { due: boolean; fresh: boolean; level: Level };
export const pickNext = gen.pickNext as (
  items: readonly TrainingItem[],
  today: string,
  filter: { space?: Space | null; company?: string | null; targets?: readonly string[]; exclude?: readonly string[] },
) => Pick | null;
export const standing = gen.standing as (items: readonly TrainingItem[], today: string) => Standing;
export const nextPassage = gen.nextPassage as (last: LastPassage | null, grade: Grade, today: string) => PassageRow;
export const tagLabel = gen.tagLabel as (key: string, personLabel?: string | null) => string;
export const normalizeTag = gen.normalizeTag as (text: string) => string;
export const vocabularyKey = gen.vocabularyKey as (text: string) => string | null;
const trainingItems = gen.trainingItems as (input: {
  exercises: unknown[];
  interviews: unknown[];
  tagRows: unknown[];
  reviews: ReviewRow[];
  catalogue: readonly RealQuestion[];
}) => TrainingItem[];

export const SPACE_ARG_LABELS = { technique: "technique", fit: "fit", code: "code" } as const;

/** Une compétence lisible (« data-structures » → « Structures de données »). */
export const skillLabel = (key: string) => tagLabel(key);

// ------------------------------------------------------------------ lectures

export const TRAINING_UNAVAILABLE =
  "L'entraînement n'est pas encore ouvert sur ton compte Kairo (mise à jour de la base en cours). Réessaie plus tard.";

type Row = Record<string, unknown>;
const PAGE = 1000;

function missing(error: { code?: string; message?: string }): boolean {
  return MISSING_CODES.has(error.code ?? "") || /schema cache|does not exist/i.test(error.message ?? "");
}

/** Toutes les lignes du compte (PostgREST rend 1 000 lignes au plus par appel). Table absente → null. */
async function readAll(sb: SupabaseClient, table: string, cols: string, max = 60_000): Promise<Row[] | null> {
  const rows: Row[] = [];
  for (let from = 0; from < max; from += PAGE) {
    const { data, error } = await sb
      .from(table)
      .select(cols)
      .order("id")
      .range(from, from + PAGE - 1);
    if (error) {
      if (missing(error)) return null;
      throw fromDbError(error);
    }
    const page = (data ?? []) as unknown as Row[];
    rows.push(...page);
    if (page.length < PAGE) break;
  }
  return rows;
}

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v : null);

export interface ExerciseDetail {
  id: string;
  interviewId: string;
  title: string;
  format: string | null;
  difficulty: string | null;
  summary: string | null;
  statement: string | null;
  rules: string[];
  toPractice: string[];
  signature: string | null;
  oralPrompt: string | null;
  space: Space;
  spaceBy: "rule" | "person";
}

export interface InterviewBrief {
  id: string;
  company: string;
  kind: string;
  title: string | null;
  heldOn: string;
  language: string | null;
}

export interface TrainingData {
  today: string;
  items: TrainingItem[];
  exercises: Map<string, ExerciseDetail>;
  interviews: Map<string, InterviewBrief>;
  /** Clés (`companyMatchKey`) des firmes visées : candidature en cours ou entretien à venir. */
  targets: string[];
  /** Le titre que la personne donne à un sujet : celui de son cours, sinon celui de sa compétence créée. */
  labels: Map<string, string>;
}

const EXERCISE_COLS = "id,interview_id,title,format,difficulty,summary,statement,rules,to_practice,signature,oral_prompt,space,space_by";
const INTERVIEW_COLS = "id,company,kind,title,held_on,language";
const REVIEW_COLS = "id,exercise_id,real_key,grade,reviewed_on,reviewed_at,stability,difficulty,due_on";
const OPEN_STATUSES = new Set(["applied", "followed_up", "replied", "interview", "offer"]);

const isSpace = (v: unknown): v is Space => v === "technique" || v === "fit" || v === "code";

function toExercise(r: Row): ExerciseDetail {
  return {
    id: String(r.id),
    interviewId: String(r.interview_id),
    title: String(r.title ?? ""),
    format: str(r.format),
    difficulty: str(r.difficulty),
    summary: str(r.summary),
    statement: str(r.statement),
    rules: chaines(r.rules),
    toPractice: chaines(r.to_practice),
    signature: str(r.signature),
    oralPrompt: str(r.oral_prompt),
    space: isSpace(r.space) ? r.space : "technique",
    spaceBy: r.space_by === "person" ? "person" : "rule",
  };
}

function toReview(r: Row): ReviewRow {
  return {
    exerciseId: str(r.exercise_id),
    realKey: str(r.real_key),
    grade: Number(r.grade) as Grade,
    reviewedOn: jour(r.reviewed_on) ?? "",
    reviewedAt: String(r.reviewed_at ?? ""),
    stability: Number(r.stability),
    difficulty: Number(r.difficulty),
    dueOn: jour(r.due_on) ?? "",
  };
}

/** Les firmes visées : candidatures en cours (envoyées, en entretien…) et entretiens à venir. */
async function readTargets(sb: SupabaseClient, interviews: InterviewBrief[], today: string): Promise<string[]> {
  const out = new Set(interviews.filter((i) => i.heldOn >= today).map((i) => companyMatchKey(i.company)));
  const apps = await sb.from("application").select("opportunity_id,status").limit(1000);
  const open = ((apps.data ?? []) as { opportunity_id: string; status: string }[]).filter((a) => OPEN_STATUSES.has(a.status));
  if (open.length) {
    const offers = await sb
      .from(OPPORTUNITY_VIEW)
      .select("id,company")
      .in("id", open.map((a) => a.opportunity_id).slice(0, 300));
    for (const o of (offers.data ?? []) as { company: string | null }[]) if (o.company) out.add(companyMatchKey(o.company));
  }
  return [...out].filter(Boolean);
}

/** Tout ce que l'entraînement lit d'un compte. Base sans la 221 → `indisponible`. */
export async function readTraining(sb: SupabaseClient, now: Date): Promise<TrainingData> {
  const today = trainingDay(now);
  const [exRows, ivRows, tagRows, reviewRows, courseRows] = await Promise.all([
    readAll(sb, "interview_exercise", EXERCISE_COLS),
    readAll(sb, "interview", INTERVIEW_COLS),
    readAll(sb, "interview_tag", "id,exercise_id,tag,label,mode"),
    readAll(sb, "training_review", REVIEW_COLS),
    readAll(sb, "subject_course", "id,subject,label", 500),
  ]);
  if (!exRows || !ivRows || !reviewRows) throw new KairoError("indisponible", TRAINING_UNAVAILABLE);
  const exercises = exRows.map(toExercise);
  const interviews: InterviewBrief[] = ivRows.map((r) => ({
    id: String(r.id),
    company: String(r.company ?? ""),
    kind: String(r.kind ?? "other"),
    title: str(r.title),
    heldOn: jour(r.held_on) ?? "",
    language: str(r.language),
  }));
  const items = trainingItems({
    exercises,
    interviews,
    tagRows: (tagRows ?? []).map((r) => ({
      exerciseId: String(r.exercise_id),
      tag: String(r.tag),
      mode: r.mode === "removed" ? "removed" : "added",
    })),
    reviews: reviewRows.map(toReview),
    catalogue: REAL_QUESTIONS,
  });
  const labels = new Map<string, string>();
  for (const r of tagRows ?? [])
    if (r.mode !== "removed" && str(r.label) && !labels.has(String(r.tag))) labels.set(String(r.tag), String(r.label));
  for (const r of courseRows ?? []) if (str(r.label)) labels.set(String(r.subject), String(r.label));
  return {
    today,
    items,
    exercises: new Map(exercises.map((e) => [e.id, e])),
    interviews: new Map(interviews.map((i) => [i.id, i])),
    targets: await readTargets(sb, interviews, today),
    labels,
  };
}

/** Le titre d'un sujet pour la personne : le sien (cours, compétence créée), sinon celui du vocabulaire. */
export const subjectLabel = (key: string, data: { labels: Map<string, string> }): string => data.labels.get(key) ?? tagLabel(key);

/**
 * La clé d'une compétence nommée par la personne (« RAG », « Fit & motivation », « rag ») : le
 * vocabulaire, sinon un de ses titres, sinon la clé de ce nom.
 */
export function resolveSkill(typed: string, data: { labels: Map<string, string> }): string {
  const known = vocabularyKey(typed);
  if (known) return known;
  const n = normalizeTag(typed);
  for (const [key, label] of data.labels) if (key === n || normalizeTag(label) === n) return key;
  return n;
}

/** Les projets et expériences de Mon CV (texte court), pour juger une réponse contre eux. */
export async function readProjects(sb: SupabaseClient, max = 10): Promise<string[]> {
  const { data, error } = await sb.from("cv_line").select("kind,text,retired_at,position").order("position").limit(300);
  if (error) return [];
  return ((data ?? []) as { kind: string; text: string; retired_at: string | null }[])
    .filter((l) => !l.retired_at && (l.kind === "project" || l.kind === "experience"))
    .map((l) => l.text.replace(/\s+/g, " ").trim().slice(0, 240))
    .filter(Boolean)
    .slice(0, max);
}

export const realByKey = (key: string): RealQuestion | undefined => REAL_QUESTIONS.find((q) => q.key === key);

/** Le nom lisible d'une firme visée par sa clé (la première question qui la cite). */
export function companyLabel(key: string, data: TrainingData): string {
  for (const iv of data.interviews.values()) if (companyMatchKey(iv.company) === key) return iv.company;
  for (const q of REAL_QUESTIONS) for (const s of q.seenAt) if (companyMatchKey(s.company) === key) return s.company;
  return key;
}
