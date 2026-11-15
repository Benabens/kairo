/**
 * Entretiens (migration 142) — le modèle, pur : ce qu'un compte garde de ses entretiens et
 * tests passés, leurs exercices, ses captures, ses réponses, ses ressources, et ses essais du
 * mode « S'entraîner ». Tout est privé au compte (RLS, bucket privé) ; rien n'est partagé.
 */

export const INTERVIEW_KINDS = [
  "online_test",
  "phone_screen",
  "technical",
  "behavioral",
  "case_study",
  "final_round",
  "other",
] as const;
export type InterviewKind = (typeof INTERVIEW_KINDS)[number];

export function interviewMeta(i: { platform: string | null; language: string | null; durationMinutes: number | null }): string[] {
  return [i.platform, i.language]
    .map((value) => value?.trim() ?? "")
    .filter(Boolean)
    .concat(i.durationMinutes ? [`${i.durationMinutes} min`] : []);
}

export const OUTCOMES = ["pending", "passed", "rejected", "no_news", "cancelled"] as const;
export type Outcome = (typeof OUTCOMES)[number];

export const DIFFICULTIES = ["easy", "medium", "hard"] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];

export const ATTEMPT_STATUSES = ["passed", "failed", "error", "timeout", "no_tests"] as const;
export type AttemptStatus = (typeof ATTEMPT_STATUSES)[number];

/** Le verdict d'UN test écrit par la personne. */
export const TEST_STATUSES = ["passed", "failed", "error"] as const;
export type TestStatus = (typeof TEST_STATUSES)[number];

export const KIND_LABELS: Record<InterviewKind, string> = {
  online_test: "Test en ligne",
  phone_screen: "Appel de présélection",
  technical: "Entretien technique",
  behavioral: "Entretien comportemental",
  case_study: "Étude de cas",
  final_round: "Superday / dernier tour",
  other: "Autre",
};

export const OUTCOME_LABELS: Record<Outcome, string> = {
  pending: "En attente",
  passed: "Réussi",
  rejected: "Refusé",
  no_news: "Sans nouvelles",
  cancelled: "Annulé",
};

export const DIFFICULTY_LABELS: Record<Difficulty, string> = {
  easy: "Facile",
  medium: "Moyen",
  hard: "Difficile",
};

export const ATTEMPT_STATUS_LABELS: Record<AttemptStatus, string> = {
  passed: "Tout passe",
  failed: "Des tests échouent",
  error: "Erreur",
  timeout: "Arrêté",
  no_tests: "Sans test",
};

/** Le langage d'une réponse quand rien ne le dit (défaut de `interview_answer.language`). */
export const DEFAULT_ANSWER_LANGUAGE = "python";
/** Une réponse ORALE gardée en prose (question d'entretien), pas du code. */
export const PROSE_LANGUAGE = "text";

/** Le type par défaut d'un entretien saisi (formulaire, base, saisie inconnue). */
export const DEFAULT_KIND: InterviewKind = "technical";

export function isKind(v: unknown): v is InterviewKind {
  return typeof v === "string" && (INTERVIEW_KINDS as readonly string[]).includes(v);
}
export function isOutcome(v: unknown): v is Outcome {
  return typeof v === "string" && (OUTCOMES as readonly string[]).includes(v);
}
export function isDifficulty(v: unknown): v is Difficulty {
  return typeof v === "string" && (DIFFICULTIES as readonly string[]).includes(v);
}
export function isAttemptStatus(v: unknown): v is AttemptStatus {
  return typeof v === "string" && (ATTEMPT_STATUSES as readonly string[]).includes(v);
}
export function isTestStatus(v: unknown): v is TestStatus {
  return typeof v === "string" && (TEST_STATUSES as readonly string[]).includes(v);
}

/** Les champs d'un entretien que la personne saisit (formulaire, import). */
export interface InterviewFields {
  company: string;
  role: string | null;
  title: string | null;
  kind: InterviewKind;
  /** AAAA-MM-JJ. */
  heldOn: string;
  platform: string | null;
  language: string | null;
  durationMinutes: number | null;
  outcome: Outcome;
  notes: string | null;
}

export interface Interview extends InterviewFields {
  id: string;
  applicationId: string | null;
  /** Le tour du catalogue de préparation que cet entretien a passé (« entreprise:tour »), migration 143. */
  prepRoundKey: string | null;
  takeaways: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface InterviewSummary extends Interview {
  exerciseCount: number;
}

/** Les champs d'un exercice que la personne saisit (formulaire, import). */
export interface ExerciseFields {
  title: string;
  difficulty: Difficulty | null;
  format: string | null;
  summary: string | null;
  statement: string | null;
  rules: string[];
  pitfalls: string[];
  toPractice: string[];
  signature: string | null;
  /** Le code fourni par l'énoncé : le départ de « S'entraîner ». */
  starterCode: string | null;
  oralPrompt: string | null;
}

export interface Exercise extends ExerciseFields {
  id: string;
  interviewId: string;
  position: number;
  /** Les tests écrits par la personne dans « S'entraîner » (Python). */
  tests: string | null;
  timeLimitMinutes: number | null;
  /** Quand la personne a dit savoir le réexpliquer (questions « sur ton test »), migration 143. */
  readyAt: string | null;
}

export interface Answer {
  id: string;
  exerciseId: string;
  label: string | null;
  language: string;
  code: string;
  note: string | null;
  recordedAt: string | null;
  createdAt: string;
}

export interface Capture {
  id: string;
  interviewId: string;
  exerciseId: string | null;
  path: string;
  mime: CaptureMime;
  bytes: number;
  caption: string | null;
  capturedAt: string | null;
  position: number;
}

export interface Resource {
  id: string;
  interviewId: string;
  exerciseId: string | null;
  title: string;
  url: string;
  note: string | null;
  position: number;
}

export interface TestResult {
  name: string;
  status: TestStatus;
  message: string | null;
}

export interface Attempt {
  id: string;
  exerciseId: string;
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
  createdAt: string;
}

/** Une fiche complète : l'entretien et tout ce qui lui appartient. */
export interface InterviewRecord {
  interview: Interview;
  exercises: Exercise[];
  answers: Answer[];
  captures: Capture[];
  resources: Resource[];
}

export const CAPTURE_MIMES = ["image/jpeg", "image/png", "image/webp"] as const;
export type CaptureMime = (typeof CAPTURE_MIMES)[number];
export const CAPTURE_MAX_BYTES = 5 * 1024 * 1024;
export const CAPTURE_BUCKET = "interview-files";

export function captureExtension(mime: CaptureMime): "jpg" | "png" | "webp" {
  return mime === "image/jpeg" ? "jpg" : mime === "image/png" ? "png" : "webp";
}

/** Le chemin imposé par la base (`interview_file_path_check`). */
export function capturePath(userId: string, interviewId: string, captureId: string, mime: CaptureMime): string {
  return `${userId}/${interviewId}/${captureId}.${captureExtension(mime)}`;
}

/** Un lien de ressource : http ou https, un hôte (même règle que `interview_resource_url_check`). */
export function isWebUrl(url: string): boolean {
  return url.length <= 2000 && /^https?:\/\/[^\s/?#]+\S*$/.test(url);
}

/** Une clé d'import admise par la base (`*_import_key_check`). */
export function importKey(...parts: string[]): string {
  const key = parts
    .map((p) => p.trim().replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, ""))
    .filter(Boolean)
    .join(":");
  return key.replace(/^[^A-Za-z0-9]+/, "").slice(0, 160);
}
