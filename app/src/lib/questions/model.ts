/**
 * Entretiens › Questions — le modèle, pur. Une question de la banque EST un exercice d'un
 * entretien (142) : l'énoncé, d'où elle vient (entreprise, type d'épreuve, date), mes réponses ;
 * la 195 y ajoute son état de révision, une réponse modèle, des notes et les compétences posées
 * par la personne. Tout est privé au compte.
 */
import type { Difficulty, InterviewKind } from "../interviews/model";
import type { Grade } from "../training/fsrs";
import type { Level, Space } from "../training/plan";

export const REVIEW_STATUSES = ["to_review", "learning", "mastered"] as const;
export type ReviewStatus = (typeof REVIEW_STATUSES)[number];

export const REVIEW_LABELS: Record<ReviewStatus, string> = {
  to_review: "À revoir",
  learning: "En cours",
  mastered: "Maîtrisée",
};

/** L'état d'une question jamais révisée. */
export const DEFAULT_STATUS: ReviewStatus = "to_review";

export function isReviewStatus(v: unknown): v is ReviewStatus {
  return typeof v === "string" && (REVIEW_STATUSES as readonly string[]).includes(v);
}

export interface Review {
  exerciseId: string;
  status: ReviewStatus;
  reviewedAt: string | null;
  reviewCount: number;
  modelAnswer: string | null;
  notes: string | null;
}

/** Une compétence posée (`added`) ou retirée (`removed`) par la personne (`interview_tag`). */
export interface TagRow {
  exerciseId: string;
  tag: string;
  label: string | null;
  mode: "added" | "removed";
}

/** Ce que la personne fait d'une compétence d'une question : posée, retirée (une proposition), ou effacée. */
export type TagState = "added" | "removed" | "none";

/** Une compétence d'une question telle que l'écran la montre. */
export interface QuestionTag {
  key: string;
  label: string;
  /** `rule` : proposée par une règle, pas encore gardée — toujours montrée comme proposée. */
  origin: "rule" | "person";
  /** Pourquoi la règle la propose (null quand la personne l'a posée elle-même). */
  reason: string | null;
}

/** Une règle propose cette compétence (gardée ou non) : la retirer la fait disparaître pour de bon. */
export function isProposal(t: QuestionTag): boolean {
  return t.reason !== null;
}

/** Une réponse gardée d'une question : du code, ou une réponse orale en prose (`text`). */
export interface QuestionAnswer {
  id: string;
  label: string | null;
  language: string;
  code: string;
  note: string | null;
}

/** Ce qu'il faut d'un exercice et de son entretien pour en faire une question de la banque. */
export interface QuestionSource {
  id: string;
  interviewId: string;
  position: number;
  title: string;
  difficulty: Difficulty | null;
  format: string | null;
  summary: string | null;
  statement: string | null;
  rules: string[];
  pitfalls: string[];
  toPractice: string[];
  signature: string | null;
  starterCode: string | null;
  oralPrompt: string | null;
  /** Les tests écrits dans « S'entraîner » (une question de code). */
  tests: string | null;
  /** Son espace, posé par la base (221) ; absent (base sans la 221) : la même règle, ici. */
  space?: Space;
  spaceBy?: "rule" | "person";
  /** Son lien de cours (224) : le sujet de son cours, et où la personne l'a travaillée ailleurs. */
  courseSubject?: string | null;
  courseUrl?: string | null;
}

/** Où en est une question dans l'entraînement (son dernier passage, 221). */
export interface Training {
  level: Level;
  /** Son jour de retour est aujourd'hui ou passé. */
  due: boolean;
  dueOn: string;
  lastOn: string;
  lastGrade: Grade;
  count: number;
}

export interface InterviewRef {
  id: string;
  company: string;
  kind: InterviewKind;
  title: string | null;
  heldOn: string;
  language: string | null;
}

export interface Question extends QuestionSource {
  space: Space;
  spaceBy: "rule" | "person";
  /** Null : jamais passée dans l'entraînement (ou base sans la 221). */
  training: Training | null;
  interview: InterviewRef;
  /** Son rang dans l'entretien (1…n) et le nombre de questions de l'entretien. */
  rank: number;
  of: number;
  review: Review;
  /** Les compétences montrées : proposées par les règles (non retirées) et posées par la personne. */
  tags: QuestionTag[];
  /** Les propositions que la personne a retirées (pour « Remettre »). */
  removed: QuestionTag[];
  answerCount: number;
}

/** Ce que la liste filtre : une compétence, un type d'épreuve, une entreprise, un état, un texte. */
export interface BankFilter {
  /** L'espace de la page (Entretien technique, fit, Code) ; null = toutes les questions. */
  space: Space | null;
  tag: string | null;
  kind: InterviewKind | null;
  company: string | null;
  status: ReviewStatus | null;
  /** Les questions d'UN entretien (lien « s'entraîner » depuis sa fiche). */
  interview: string | null;
  q: string;
}

export const EMPTY_FILTER: BankFilter = { space: null, tag: null, kind: null, company: null, status: null, interview: null, q: "" };

/** « topic » (défaut) : par compétence, celles du profil d'abord ; « recent » : l'épreuve la plus récente ; « review » : à revoir d'abord. */
export type BankSort = "topic" | "recent" | "review";
