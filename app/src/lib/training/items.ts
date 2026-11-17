/**
 * Entraînement — assembler les questions d'entraînement d'un compte, pur : ses exercices
 * (`interview_exercise`, avec l'espace posé par la base, 221), leurs compétences (les mêmes règles
 * que la banque de questions, corrigées par la personne), les questions vues en vrai du catalogue,
 * et le dernier passage de chacune (`training_review`). Aucune lecture ici.
 *
 * Le MCP en garde une copie générée (`npm run sync:training`) : ne jamais l'éditer là-bas.
 */
import type { InterviewKind } from "../interviews/model";
import { proposeTags } from "../questions/tags";
import { schedule, type Grade } from "./fsrs";
import type { LastPassage, Space, TrainingItem } from "./plan";
import type { RealQuestion } from "./real-questions";

/** Le fuseau du jour d'entraînement (celui des Échéances, `agenda/when.ts`). */
export const TRAINING_TIME_ZONE = "Europe/Zurich";

const DAY_FORMAT = new Intl.DateTimeFormat("en-CA", { timeZone: TRAINING_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" });

/** Aujourd'hui (AAAA-MM-JJ) pour le moteur : à 0 h 30 à Lausanne, c'est déjà le lendemain. */
export function trainingDay(now: Date = new Date()): string {
  return DAY_FORMAT.format(now);
}

/** Mots qui ne distinguent pas une firme (« Jane Street Capital » = « Jane Street »). */
const NOISE = new Set([
  "ag", "bv", "capital", "co", "company", "corp", "corporation", "gmbh", "group", "holdings", "inc", "investments",
  "limited", "llc", "lp", "ltd", "management", "nv", "partners", "plc", "sa", "sarl", "securities", "the", "trading",
]);

/** Clé de comparaison d'un nom de firme : minuscules, sans accents ni ponctuation, sans « Capital », « Group »… */
export function companyMatchKey(name: string): string {
  const words = name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    // « B.V. », « L.L.C. » : les lettres séparées par des points ne font qu'un mot.
    .replace(/\b([a-z])\.(?=[a-z]\b)/g, "$1")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);
  const kept = words.filter((w) => !NOISE.has(w));
  return (kept.length ? kept : words).join(" ");
}

/** Un passage tel que la base le rend (colonnes utiles de `training_review`). */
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

/** Le dernier passage de chaque question (clé = id d'exercice ou clé vue en vrai), et leur nombre. */
export function lastPassages(rows: readonly ReviewRow[]): Map<string, LastPassage> {
  const out = new Map<string, LastPassage & { at: string }>();
  for (const r of rows) {
    const key = r.exerciseId ?? r.realKey;
    if (!key) continue;
    const prev = out.get(key);
    const count = (prev?.count ?? 0) + 1;
    const later = !prev || r.reviewedOn > prev.on || (r.reviewedOn === prev.on && r.reviewedAt > prev.at);
    if (later) {
      out.set(key, {
        on: r.reviewedOn,
        at: r.reviewedAt,
        grade: r.grade,
        dueOn: r.dueOn,
        memory: { stability: r.stability, difficulty: r.difficulty },
        count,
      });
    } else prev.count = count;
  }
  return new Map([...out].map(([k, { at: _at, ...last }]) => [k, last]));
}

export interface ExerciseLite {
  id: string;
  interviewId: string;
  title: string;
  format: string | null;
  summary: string | null;
  statement: string | null;
  signature: string | null;
  space: Space;
}

export interface InterviewLite {
  id: string;
  company: string;
  kind: InterviewKind;
  heldOn: string;
  language: string | null;
}

export interface TagRowLite {
  exerciseId: string;
  tag: string;
  mode: "added" | "removed";
}

export interface TrainingInput {
  exercises: readonly ExerciseLite[];
  interviews: readonly InterviewLite[];
  tagRows: readonly TagRowLite[];
  reviews: readonly ReviewRow[];
  catalogue: readonly RealQuestion[];
}

/** Les compétences d'une de mes questions : celles des règles, moins celles retirées, plus celles posées. */
export function skillsOf(e: ExerciseLite, iv: InterviewLite, rows: readonly TagRowLite[]): string[] {
  const removed = new Set(rows.filter((r) => r.mode === "removed").map((r) => r.tag));
  const proposed = proposeTags({ ...e, language: iv.language, kind: iv.kind }).map((p) => p.key);
  const added = rows.filter((r) => r.mode === "added").map((r) => r.tag);
  return [...new Set([...proposed.filter((k) => !removed.has(k)), ...added])];
}

/** Toutes les questions d'entraînement du compte : les siennes d'abord, puis celles vues en vrai. */
export function trainingItems(input: TrainingInput): TrainingItem[] {
  const last = lastPassages(input.reviews);
  const interviews = new Map(input.interviews.map((i) => [i.id, i]));
  const rowsOf = new Map<string, TagRowLite[]>();
  for (const r of input.tagRows) rowsOf.set(r.exerciseId, [...(rowsOf.get(r.exerciseId) ?? []), r]);
  const mine: TrainingItem[] = input.exercises.flatMap((e) => {
    const iv = interviews.get(e.interviewId);
    if (!iv) return [];
    return [
      {
        key: e.id,
        space: e.space,
        source: "mine" as const,
        companies: [companyMatchKey(iv.company)],
        skills: skillsOf(e, iv, rowsOf.get(e.id) ?? []),
        seenOn: iv.heldOn || null,
        last: last.get(e.id) ?? null,
      },
    ];
  });
  return [...mine, ...catalogueItems(input.catalogue, last)];
}

function catalogueItems(catalogue: readonly RealQuestion[], last: Map<string, LastPassage>): TrainingItem[] {
  return catalogue.map((q) => ({
    key: q.key,
    space: q.space,
    source: "catalogue" as const,
    companies: [...new Set(q.seenAt.flatMap((s) => [s.company, ...(s.aliases ?? [])].map(companyMatchKey)))],
    skills: [...q.skills],
    seenOn: null,
    last: last.get(q.key) ?? null,
  }));
}

/** Une question de la banque de l'app, ce qu'en lit l'entraînement (ses compétences sont déjà calculées). */
export interface BankQuestionLite {
  id: string;
  space: Space;
  interview: { company: string; heldOn: string };
  tags: readonly { key: string }[];
}

/** Les mêmes questions que `trainingItems`, à partir de la banque déjà assemblée par l'app. */
export function itemsOfBank(questions: readonly BankQuestionLite[], reviews: readonly ReviewRow[], catalogue: readonly RealQuestion[]): TrainingItem[] {
  const last = lastPassages(reviews);
  const mine = questions.map(
    (q): TrainingItem => ({
      key: q.id,
      space: q.space,
      source: "mine",
      companies: [companyMatchKey(q.interview.company)],
      skills: q.tags.map((t) => t.key),
      seenOn: q.interview.heldOn || null,
      last: last.get(q.id) ?? null,
    }),
  );
  return [...mine, ...catalogueItems(catalogue, last)];
}

/** Les colonnes d'un passage à écrire (`training_review`) : la note du jour et la mémoire qui en sort. */
export interface PassageRow {
  grade: Grade;
  reviewed_on: string;
  elapsed_days: number;
  stability: number;
  difficulty: number;
  interval_days: number;
  due_on: string;
}

/** Le passage noté `grade` le jour `today`, à partir du dernier (null : question jamais passée). */
export function nextPassage(last: LastPassage | null, grade: Grade, today: string): PassageRow {
  const s = schedule(last ? { on: last.on, memory: last.memory } : null, grade, today);
  return {
    grade,
    reviewed_on: today,
    elapsed_days: s.elapsedDays,
    stability: s.memory.stability,
    difficulty: s.memory.difficulty,
    interval_days: s.intervalDays,
    due_on: s.dueOn,
  };
}
