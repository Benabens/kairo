/**
 * « Mes compétences », pur (227, 229 ; CONTEXT.md › « Entraînement : le cours de la personne »).
 * Les sujets sont ceux que la personne a écrits (`subject_course`, avec leur sorte) et les
 * compétences de ses questions ; chacun a sa page : son cours (ses ajouts fondus dedans), ses
 * questions avec leur état de répétition, ce qui lui a manqué, les entretiens où il est tombé, ses
 * lignes liées de Mon CV. La liste ne montre que les sujets À ELLE (un cours, ou une compétence
 * qu'elle a posée sur une question) ; les compétences devinées par les règles et les sujets
 * qu'elle a retirés sont « de côté », rouverts d'un clic. Aucune lecture ici.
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
  /** Retiré de la liste par la personne (229). */
  hidden?: boolean;
}

/** Un ajout au cours (dans l'app avant le 30/11, ou par Claude) : affiché fondu dans la note, il y entre pour de bon quand la personne la modifie. */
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
  /** `person` : posée par la personne ; `rule` (ou absent) : devinée par une règle. */
  tags: readonly { key: string; label: string; origin?: "rule" | "person" }[];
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

export interface SubjectRow {
  key: string;
  label: string;
  kind: SubjectKind;
  questions: number;
  course: CourseState;
  /** Retiré de la liste par la personne. */
  hidden: boolean;
  /** Ni cours, ni compétence posée à la main : deviné par les règles. */
  guessed: boolean;
  /** Dernier signe de vie : cours modifié, ajout, entretien où il est tombé. */
  lastAt: string;
}

/** Chaque sujet, dans sa rubrique ; ceux « de côté » (devinés, retirés) y sont aussi, marqués. */
export interface SubjectList {
  skills: SubjectRow[];
  projects: SubjectRow[];
}

export type SubjectSort = "recent" | "alpha";

export const isShelved = (r: SubjectRow) => r.hidden || r.guessed;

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
  hidden: boolean;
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

const courseState = (c: SubjectCourse | null): CourseState => (!c ? "none" : c.body.trim() ? "written" : "empty");

export function questionState(t: SubjectQuestionSource["training"]): QuestionState {
  if (!t) return "new";
  if (t.due) return "due";
  return t.level === "new" ? "new" : t.level;
}

/** Chaque sujet, une fois : son cours, son libellé, ses questions, posé à la main ou non. */
function collect(input: SubjectsInput) {
  const subjects = new Map<
    string,
    { key: string; label: string; course: SubjectCourse | null; questions: SubjectQuestionSource[]; byHand: boolean }
  >();
  for (const c of input.courses) subjects.set(c.subject, { key: c.subject, label: c.label, course: c, questions: [], byHand: false });
  for (const q of input.questions) {
    for (const t of new Set(q.tags.map((t) => t.key))) {
      let s = subjects.get(t);
      if (!s) subjects.set(t, (s = { key: t, label: q.tags.find((x) => x.key === t)?.label ?? tagLabel(t), course: null, questions: [], byHand: false }));
      s.questions.push(q);
      if (q.tags.some((x) => x.key === t && x.origin === "person")) s.byHand = true;
    }
  }
  return subjects;
}

const max = (a: string, b: string) => (b > a ? b : a);

/**
 * La liste : les compétences puis les projets ; dans chaque rubrique, les plus récents d'abord
 * (cours modifié, ajout, entretien) ou de A à Z.
 */
export function subjectList(input: SubjectsInput, sort: SubjectSort = "recent"): SubjectList {
  const lastEntry = new Map<string, string>();
  for (const e of input.entries ?? []) lastEntry.set(e.subject, max(lastEntry.get(e.subject) ?? "", e.createdAt));
  const rows: SubjectRow[] = [...collect(input).values()].map((s) => {
    const lastAt = s.questions.reduce((m, q) => max(m, q.interview.heldOn), max(s.course?.updatedAt ?? "", lastEntry.get(s.key) ?? ""));
    return {
      key: s.key,
      label: s.label,
      kind: s.course?.kind ?? "skill",
      questions: s.questions.length,
      course: courseState(s.course),
      hidden: s.course?.hidden === true,
      guessed: !s.course && !s.byHand,
      lastAt,
    };
  });
  return sortSubjects({ skills: rows.filter((r) => r.kind === "skill"), projects: rows.filter((r) => r.kind === "project") }, sort);
}

const byName = (a: SubjectRow, b: SubjectRow) => a.label.localeCompare(b.label, "fr");

/** Les plus récents d'abord (à égalité, par nom), ou de A à Z. */
export function sortSubjects(list: SubjectList, sort: SubjectSort): SubjectList {
  const cmp = sort === "alpha" ? byName : (a: SubjectRow, b: SubjectRow) => b.lastAt.localeCompare(a.lastAt) || byName(a, b);
  return { skills: [...list.skills].sort(cmp), projects: [...list.projects].sort(cmp) };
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

/**
 * Ce que la liste montre : les sujets de la personne ; ceux de côté aussi quand elle les affiche ou
 * quand elle cherche (une recherche trouve tout).
 */
export function visibleSubjects(list: SubjectList, text: string, showShelved: boolean): SubjectList {
  const found = filterSubjects(list, text);
  if (showShelved || text.trim()) return found;
  return { skills: found.skills.filter((r) => !isShelved(r)), projects: found.projects.filter((r) => !isShelved(r)) };
}

/** Combien de sujets sont de côté : devinés par les règles, retirés par la personne. */
export function shelfCount(list: SubjectList): { guessed: number; hidden: number } {
  const all = [...list.skills, ...list.projects];
  return { guessed: all.filter((r) => r.guessed && !r.hidden).length, hidden: all.filter((r) => r.hidden).length };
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
    hidden: s.course?.hidden === true,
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

export function subjectHref(key: string): string {
  return `/competences/${encodeURIComponent(key)}`;
}

/** La série d'entraînement sur la compétence du sujet (50 questions au plus). */
export function trainHref(key: string, count: number): string {
  return `/entrainement/serie?competence=${encodeURIComponent(key)}&n=${Math.max(1, Math.min(50, count))}`;
}

/** La note d'un sujet : son cours, puis ses ajouts fondus dedans, sans date ni séparation. */
export function noteText(body: string, entries: readonly Pick<CourseEntry, "body">[]): string {
  return [body, ...entries.map((e) => e.body)]
    .map((t) => t.trim())
    .filter(Boolean)
    .join("\n\n");
}
