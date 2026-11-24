/**
 * Démonstration de la banque de questions sans base (mode fixtures) : les entretiens INVENTÉS
 * de `interviews/demo.ts`, l'état de révision et les compétences tenus en mémoire du serveur
 * de développement.
 */
import { lastPassages, nextPassage, trainingDay } from "../training/items";
import type { Grade } from "../training/fsrs";
import type { PassageView } from "../training/rows";
import { demoBankSources } from "../interviews/demo";
import { buildBank } from "./bank";
import type { BankRead } from "./db";
import type { Course } from "../courses/model";
import { DEFAULT_STATUS, type QuestionAnswer, type Review, type ReviewStatus, type TagRow } from "./model";

// Sur `globalThis` : en développement, chaque route a sa copie du module ; l'état doit être le même partout.
const shared = globalThis as {
  __kairoQuestionsDemo?: {
    reviews: Map<string, Review>;
    tagRows: Map<string, TagRow>;
    passages: PassageView[];
    courses?: Map<string, Course>;
    courseLinks?: Map<string, string | null>;
  };
};
shared.__kairoQuestionsDemo ??= { reviews: new Map(), tagRows: new Map(), passages: [] };
shared.__kairoQuestionsDemo.passages ??= [];
// Un cours INVENTÉ, pour voir « Mon cours » sur les questions de SQL de la démonstration.
shared.__kairoQuestionsDemo.courses ??= new Map([
  [
    "sql",
    {
      subject: "sql",
      label: "SQL",
      body:
        "## Les jointures\nUne **jointure interne** ne garde que les lignes qui ont une correspondance des deux côtés ; une **jointure externe** garde aussi celles d'un côté, avec `NULL` en face.\n\n- `LEFT JOIN` : toutes les lignes de gauche\n- `FULL JOIN` : toutes les lignes des deux côtés\n\n> [!tip] À dire en entretien\n> Donner un exemple : les clients sans commande sortent avec un `LEFT JOIN`.",
      origin: "app" as const,
      sourceUrl: null,
      updatedAt: new Date().toISOString(),
    },
  ],
]);
shared.__kairoQuestionsDemo.courseLinks ??= new Map();
const { reviews, tagRows, passages } = shared.__kairoQuestionsDemo;
const courses = shared.__kairoQuestionsDemo.courses;
const courseLinks = shared.__kairoQuestionsDemo.courseLinks;

export function demoBank(): BankRead {
  const { interviews, exercises: raw, answers } = demoBankSources();
  const exercises = raw.map((e) => (courseLinks.has(e.id) ? { ...e, courseSubject: courseLinks.get(e.id) ?? null } : e));
  const answerCounts: Record<string, number> = {};
  for (const a of answers) answerCounts[a.exerciseId] = (answerCounts[a.exerciseId] ?? 0) + 1;
  return {
    available: true,
    questions: buildBank({ interviews, exercises, reviews: [...reviews.values()], tagRows: [...tagRows.values()], answerCounts, passages, today: trainingDay() }),
    stateAvailable: true,
    profileLanguages: ["Python", "SQL", "TypeScript"],
    // Démonstration : les passages de l'entraînement tenus en mémoire du serveur de développement.
    trainingAvailable: true,
    passages: [...passages],
    today: trainingDay(),
    coursesAvailable: true,
    courses: [...courses.values()],
  };
}

export function demoSaveCourse(input: { subject: string; label: string; body: string }): Course {
  const c: Course = { ...input, origin: "app", sourceUrl: courses.get(input.subject)?.sourceUrl ?? null, updatedAt: new Date().toISOString() };
  courses.set(input.subject, c);
  return c;
}

export function demoLinkCourse(exerciseId: string, subject: string | null): void {
  courseLinks.set(exerciseId, subject);
}

export function demoAnswers(exerciseIds: string[]): Record<string, QuestionAnswer[]> {
  const out: Record<string, QuestionAnswer[]> = {};
  for (const a of demoBankSources().answers) {
    if (!exerciseIds.includes(a.exerciseId)) continue;
    (out[a.exerciseId] ??= []).push({ id: a.id, label: a.label, language: a.language, code: a.code, note: a.note });
  }
  return out;
}

function current(exerciseId: string): Review {
  return reviews.get(exerciseId) ?? { exerciseId, status: DEFAULT_STATUS, reviewedAt: null, reviewCount: 0, modelAnswer: null, notes: null };
}

export function demoMark(exerciseId: string, status: ReviewStatus): Review {
  const r = current(exerciseId);
  const next = { ...r, status, reviewedAt: new Date().toISOString(), reviewCount: r.reviewCount + 1 };
  reviews.set(exerciseId, next);
  return next;
}

export function demoSaveText(exerciseId: string, field: "modelAnswer" | "notes", value: string | null): Review {
  const next = { ...current(exerciseId), [field]: value };
  reviews.set(exerciseId, next);
  return next;
}

export function demoSetTag(exerciseId: string, tag: string, label: string | null, state: "added" | "removed" | "none"): void {
  const key = `${exerciseId}:${tag}`;
  if (state === "none") tagRows.delete(key);
  else tagRows.set(key, { exerciseId, tag, label, mode: state });
}

/** Une note de la démonstration : le même moteur que la base, gardé en mémoire. */
export function demoGrade(key: { exerciseId: string } | { realKey: string }, grade: Grade, feedback: string | null) {
  const k = "exerciseId" in key ? key.exerciseId : key.realKey;
  const today = trainingDay();
  const last = lastPassages(passages).get(k) ?? null;
  const p = nextPassage(last, grade, today);
  const id = crypto.randomUUID();
  passages.push({
    id,
    exerciseId: "exerciseId" in key ? key.exerciseId : null,
    realKey: "realKey" in key ? key.realKey : null,
    grade,
    reviewedOn: p.reviewed_on,
    reviewedAt: new Date().toISOString(),
    stability: p.stability,
    difficulty: p.difficulty,
    dueOn: p.due_on,
    feedback,
    origin: "app",
  });
  return { id, grade, reviewedOn: p.reviewed_on, dueOn: p.due_on, intervalDays: p.interval_days, count: (last?.count ?? 0) + 1 };
}

export function demoUndo(id: string): void {
  const i = passages.findIndex((p) => p.id === id);
  if (i >= 0) passages.splice(i, 1);
}
