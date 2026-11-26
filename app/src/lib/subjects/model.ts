/**
 * « Mes compétences », pur (227 ; CONTEXT.md › « Entraînement : le cours de la personne »).
 * Les sujets de la personne sont ceux qu'elle a écrits (`subject_course`, avec leur sorte) et les
 * compétences de ses questions ; chacun a sa page : son cours et ses ajouts, ses questions avec leur
 * état de répétition, ce qui lui a manqué, les entretiens où il est tombé, ses lignes liées de Mon CV.
 * Aucune lecture ici.
 */
import type { Course } from "../courses/model";
import type { InterviewKind } from "../interviews/model";
import { tagLabel } from "../questions/tags";
import { foldText } from "../search";
import type { Level } from "../training/plan";

export type SubjectKind = "skill" | "project";

export const SUBJECT_KIND_LABELS: Record<SubjectKind, string> = { skill: "Compétence", project: "Projet" };

export function isSubjectKind(v: unknown): v is SubjectKind {
  return v === "skill" || v === "project";
}

/** Le cours d'un sujet, avec sa sorte (227 ; sans elle, toujours une compétence). */
export interface SubjectCourse extends Course {
  kind: SubjectKind;
}

/** Un ajout au cours : un morceau daté, jamais fondu dans le cours. */
export interface CourseEntry {
  id: string;
  subject: string;
  body: string;
  origin: "app" | "mcp";
  createdAt: string;
}

export const ENTRY_MAX = 20_000;

/** Une ligne de Mon CV reliée à un sujet. */
export interface CvLink {
  subject: string;
  cvLineId: string;
}

/** Une ligne de Mon CV, ce qu'en lit la page. */
export interface CvLineRef {
  id: string;
  text: string;
  section: string | null;
  parentId: string | null;
  retired: boolean;
}

/** Une question de la personne, ce qu'en lit la page (une question de la banque convient). */
export interface SubjectQuestionSource {
  id: string;
  title: string;
  tags: readonly { key: string; label: string }[];
  training: { level: Level; due: boolean } | null;
  interview: { id: string; company: string; kind: InterviewKind; title: string | null; heldOn: string };
  toPractice: readonly string[];
}

export interface SubjectsInput {
  questions: readonly SubjectQuestionSource[];
  courses: readonly SubjectCourse[];
  entries?: readonly CourseEntry[];
  cvLinks?: readonly CvLink[];
  cvLines?: readonly CvLineRef[];
}

/** Le cours d'un sujet : écrit, créé mais vide, ou pas de cours du tout. */
export type CourseState = "written" | "empty" | "none";

export const COURSE_STATE_LABELS: Record<CourseState, string> = { written: "Cours écrit", empty: "Cours à écrire", none: "Pas de cours" };

export interface SubjectRow {
  key: string;
  label: string;
  kind: SubjectKind;
  questions: number;
  course: CourseState;
  /** « 7 questions · Cours à écrire » */
  meta: string;
}

export interface SubjectList {
  skills: SubjectRow[];
  projects: SubjectRow[];
}

export type QuestionState = "new" | "due" | "weak" | "learning" | "mastered";

export const QUESTION_STATE_LABELS: Record<QuestionState, string> = {
  new: "Nouvelle",
  due: "À revoir",
  weak: "Faible",
  learning: "En cours",
  mastered: "Maîtrisée",
};

export interface SubjectQuestion {
  id: string;
  title: string;
  company: string;
  heldOn: string;
  state: QuestionState;
}

export interface SubjectInterview {
  id: string;
  company: string;
  kind: InterviewKind;
  title: string | null;
  heldOn: string;
  questions: number;
}

export interface MissedItem {
  text: string;
  questionId: string;
  questionTitle: string;
}

export interface LinkedLine {
  id: string;
  text: string;
  /** La ligne parente (le poste d'une puce), sinon la rubrique du CV. */
  context: string | null;
  retired: boolean;
}

export interface SubjectView {
  key: string;
  label: string;
  kind: SubjectKind;
  course: SubjectCourse | null;
  courseState: CourseState;
  counts: Record<QuestionState, number>;
  questions: SubjectQuestion[];
  missed: MissedItem[];
  interviews: SubjectInterview[];
  entries: CourseEntry[];
  lines: LinkedLine[];
  /** Les lignes non retirées qu'on peut encore relier. */
  choices: LinkedLine[];
}

const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

const courseState = (c: SubjectCourse | null): CourseState => (!c ? "none" : c.body.trim() ? "written" : "empty");

export function questionState(t: SubjectQuestionSource["training"]): QuestionState {
  if (!t) return "new";
  if (t.due) return "due";
  return t.level === "new" ? "new" : t.level;
}

/** Chaque sujet, une fois : son cours, son libellé, ses questions. */
function collect(input: SubjectsInput) {
  const subjects = new Map<string, { key: string; label: string; course: SubjectCourse | null; questions: SubjectQuestionSource[] }>();
  for (const c of input.courses) subjects.set(c.subject, { key: c.subject, label: c.label, course: c, questions: [] });
  for (const q of input.questions) {
    for (const t of new Set(q.tags.map((t) => t.key))) {
      let s = subjects.get(t);
      if (!s) subjects.set(t, (s = { key: t, label: q.tags.find((x) => x.key === t)?.label ?? tagLabel(t), course: null, questions: [] }));
      s.questions.push(q);
    }
  }
  return subjects;
}

function rowMeta(kind: SubjectKind, questions: number, course: CourseState): string {
  const n = questions ? plural(questions, "question", "questions") : kind === "project" ? "Aucune question reliée" : null;
  return [n, COURSE_STATE_LABELS[course]].filter(Boolean).join(" · ");
}

/**
 * La liste : les compétences puis les projets ; dans chaque rubrique, les sujets qui ont un cours
 * d'abord, puis les plus fournis en questions, puis par nom.
 */
export function subjectList(input: SubjectsInput): SubjectList {
  const rows: SubjectRow[] = [...collect(input).values()].map((s) => {
    const kind = s.course?.kind ?? "skill";
    const course = courseState(s.course);
    return { key: s.key, label: s.label, kind, questions: s.questions.length, course, meta: rowMeta(kind, s.questions.length, course) };
  });
  rows.sort(
    (a, b) =>
      Number(b.course !== "none") - Number(a.course !== "none") || b.questions - a.questions || a.label.localeCompare(b.label, "fr"),
  );
  return { skills: rows.filter((r) => r.kind === "skill"), projects: rows.filter((r) => r.kind === "project") };
}

/** Chaque mot cherché doit se trouver dans le nom du sujet (ou sa clé), sans accents ni casse. */
export function filterSubjects(list: SubjectList, text: string): SubjectList {
  const words = foldText(text).split(/\s+/).filter(Boolean);
  if (!words.length) return list;
  const keep = (r: SubjectRow) => {
    const hay = foldText(`${r.label} ${r.key}`);
    return words.every((w) => hay.includes(w));
  };
  return { skills: list.skills.filter(keep), projects: list.projects.filter(keep) };
}

/** L'ordre des sujets à l'écran (j / k) : les compétences, puis les projets. */
export function subjectOrder(list: SubjectList): string[] {
  return [...list.skills, ...list.projects].map((r) => r.key);
}

const byRecent = (a: SubjectQuestionSource, b: SubjectQuestionSource) =>
  b.interview.heldOn.localeCompare(a.interview.heldOn) || a.interview.company.localeCompare(b.interview.company);

/** La page d'un sujet ; null s'il n'est ni écrit ni la compétence d'une question. */
export function subjectView(input: SubjectsInput, key: string): SubjectView | null {
  const s = collect(input).get(key);
  if (!s) return null;
  const questions = [...s.questions].sort(byRecent);
  const counts: Record<QuestionState, number> = { new: 0, due: 0, weak: 0, learning: 0, mastered: 0 };
  const list = questions.map((q): SubjectQuestion => {
    const state = questionState(q.training);
    counts[state] += 1;
    return { id: q.id, title: q.title, company: q.interview.company, heldOn: q.interview.heldOn, state };
  });

  const interviews = new Map<string, SubjectInterview>();
  for (const q of questions) {
    const i = interviews.get(q.interview.id);
    if (i) i.questions += 1;
    else interviews.set(q.interview.id, { ...q.interview, questions: 1 });
  }

  const cvLines = input.cvLines ?? [];
  const byId = new Map(cvLines.map((l) => [l.id, l]));
  const linked = new Set((input.cvLinks ?? []).filter((l) => l.subject === key).map((l) => l.cvLineId));
  const ref = (l: CvLineRef): LinkedLine => ({
    id: l.id,
    text: l.text,
    context: (l.parentId ? byId.get(l.parentId)?.text : null) ?? l.section,
    retired: l.retired,
  });

  return {
    key,
    label: s.label,
    kind: s.course?.kind ?? "skill",
    course: s.course,
    courseState: courseState(s.course),
    counts,
    questions: list,
    missed: questions.flatMap((q) => q.toPractice.map((text) => ({ text, questionId: q.id, questionTitle: q.title }))),
    interviews: [...interviews.values()],
    entries: (input.entries ?? []).filter((e) => e.subject === key).sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    lines: cvLines.filter((l) => linked.has(l.id)).map(ref),
    choices: cvLines.filter((l) => !l.retired && !linked.has(l.id)).map(ref),
  };
}

/** « 7 questions, jamais travaillées · 1 entretien · cours à écrire » */
export function statsLine(v: SubjectView): string {
  const n = v.questions.length;
  const questions = n
    ? `${plural(n, "question", "questions")}${v.counts.new === n ? (n > 1 ? ", jamais travaillées" : ", jamais travaillée") : ""}`
    : v.kind === "project"
      ? "Aucune question reliée"
      : null;
  const interviews = v.interviews.length ? plural(v.interviews.length, "entretien", "entretiens") : null;
  const course = COURSE_STATE_LABELS[v.courseState].toLowerCase();
  return [questions, interviews, questions || interviews ? course : COURSE_STATE_LABELS[v.courseState]].filter(Boolean).join(" · ");
}

export function subjectHref(key: string): string {
  return `/competences/${encodeURIComponent(key)}`;
}

/** La série d'entraînement sur la compétence du sujet (50 questions au plus). */
export function trainHref(key: string, count: number): string {
  return `/entrainement/serie?competence=${encodeURIComponent(key)}&n=${Math.max(1, Math.min(50, count))}`;
}
