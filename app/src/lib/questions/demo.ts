/**
 * Démonstration de la banque de questions sans base (mode fixtures) : les entretiens INVENTÉS
 * de `interviews/demo.ts`, l'état de révision et les compétences tenus en mémoire du serveur
 * de développement.
 */
import { demoBankSources } from "../interviews/demo";
import { buildBank } from "./bank";
import type { BankRead } from "./db";
import { DEFAULT_STATUS, type QuestionAnswer, type Review, type ReviewStatus, type TagRow } from "./model";

// Sur `globalThis` : en développement, chaque route a sa copie du module ; l'état doit être le même partout.
const shared = globalThis as { __kairoQuestionsDemo?: { reviews: Map<string, Review>; tagRows: Map<string, TagRow> } };
shared.__kairoQuestionsDemo ??= { reviews: new Map(), tagRows: new Map() };
const { reviews, tagRows } = shared.__kairoQuestionsDemo;

export function demoBank(): BankRead {
  const { interviews, exercises, answers } = demoBankSources();
  const answerCounts: Record<string, number> = {};
  for (const a of answers) answerCounts[a.exerciseId] = (answerCounts[a.exerciseId] ?? 0) + 1;
  return {
    available: true,
    questions: buildBank({ interviews, exercises, reviews: [...reviews.values()], tagRows: [...tagRows.values()], answerCounts }),
    stateAvailable: true,
    profileLanguages: ["Python", "SQL", "TypeScript"],
    interviewCount: interviews.length,
  };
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
