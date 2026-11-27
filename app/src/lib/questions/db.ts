/**
 * Entretiens › Questions en base. Les questions sont les exercices des entretiens (142) ;
 * l'état de révision et les compétences gardées viennent de la 195. Le client est injecté
 * (session du compte) : la RLS ne rend et n'accepte que ses lignes.
 *
 * Sans la 142 : `{ available: false }`. Sans la 195 : la banque se lit (questions, compétences
 * proposées par les règles), `stateAvailable` est faux et l'écriture dit « pas encore
 * disponible » — jamais une panne de l'écran.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { cleanProfile } from "../apply-profile";
import { isDifficulty, isKind, type InterviewKind } from "../interviews/model";
import { buildBank } from "./bank";
import { readCourses } from "../courses/db";
import type { Course } from "../courses/model";
import { toReviewRow, TRAINING_REVIEW_COLS, type PassageView } from "../training/rows";
import { trainingDay } from "../training/items";
import { isSpace } from "../training/plan";
import {
  DEFAULT_STATUS,
  isReviewStatus,
  type InterviewRef,
  type Question,
  type QuestionAnswer,
  type QuestionSource,
  type Review,
  type ReviewStatus,
  type TagRow,
  type TagState,
} from "./model";

export const QUESTIONS_UNAVAILABLE = "Les questions ne sont pas encore disponibles. Réessaie plus tard.";
export const STATE_UNAVAILABLE = "Le suivi des questions n'est pas encore disponible : tes questions restent lisibles, réessaie plus tard.";
export const WRITE_FAILED = "L'enregistrement n'a pas abouti. Réessaie.";

export type BankRead =
  | { available: false }
  | {
      available: true;
      questions: Question[];
      /** La 195 est-elle là (état, réponse modèle, notes, compétences gardées) ? */
      stateAvailable: boolean;
      /** Les compétences du vocabulaire que le profil candidat déclare (ses langages). */
      profileLanguages: string[];
      /** La 221 est-elle là (espaces posés par la base, passages de l'entraînement) ? */
      trainingAvailable: boolean;
      /** Tous les passages du compte (ses questions et celles vues en vrai). */
      passages: PassageView[];
      /** Le jour du moteur (Lausanne). */
      today: string;
      /** La 224 est-elle là (le cours de la personne) ? */
      coursesAvailable: boolean;
      courses: Course[];
    };

type Row = Record<string, unknown>;

function isMissing(error: { code?: string }): boolean {
  return error.code === "PGRST205" || error.code === "42P01" || error.code === "PGRST202" || error.code === "42883";
}

function failure(error: { code?: string; message: string }): Error {
  if (isMissing(error)) return new Error(STATE_UNAVAILABLE);
  if (/interview_tag_cap/.test(error.message)) return new Error("20 000 compétences au plus : retire celles qui ne servent plus.");
  if (/_exercise_fkey/.test(error.message)) return new Error("Cette question n'existe plus. Recharge la page.");
  if (error.code === "23514") return new Error("Un champ est trop long ou n'a pas la forme attendue.");
  console.warn("[kairo/questions] écriture refusée :", error.code ?? "sans code");
  return new Error(WRITE_FAILED);
}

const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
const num = (v: unknown): number | null => (typeof v === "number" ? v : null);
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

const PAGE = 1000;

/**
 * Toutes les lignes d'une table du compte (PostgREST rend au plus 1 000 lignes par appel). Pas
 * `fetchAllRows` (data.ts) : il faut ici le CODE de l'erreur, pour dire « table absente ».
 */
async function readAll(sb: SupabaseClient, table: string, cols: string): Promise<{ rows: Row[]; error: { code?: string; message: string } | null }> {
  const rows: Row[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await sb.from(table).select(cols).order("id").range(from, from + PAGE - 1);
    if (error) return { rows, error };
    rows.push(...((data ?? []) as unknown as Row[]));
    if (!data || data.length < PAGE) return { rows, error: null };
  }
}

const EXERCISE_COLS = "id,interview_id,position,title,difficulty,format,summary,statement,rules,pitfalls,to_practice,signature,starter_code,oral_prompt,tests";
/** Les colonnes de la 221 : absentes (code 42703), la banque se lit sans, la règle de l'app range. */
const SPACE_COLS = ",space,space_by";
/** Les colonnes de la 224 (lien de cours) : absentes, la banque se lit sans. */
const COURSE_LINK_COLS = ",course_subject,course_url";
const REVIEW_COLS = "id,exercise_id,status,reviewed_at,review_count,model_answer,notes";

function toSource(r: Row): QuestionSource {
  return {
    id: String(r.id),
    interviewId: String(r.interview_id),
    position: num(r.position) ?? 0,
    title: String(r.title ?? ""),
    difficulty: isDifficulty(r.difficulty) ? r.difficulty : null,
    format: str(r.format),
    summary: str(r.summary),
    statement: str(r.statement),
    rules: strs(r.rules),
    pitfalls: strs(r.pitfalls),
    toPractice: strs(r.to_practice),
    signature: str(r.signature),
    starterCode: str(r.starter_code),
    oralPrompt: str(r.oral_prompt),
    tests: str(r.tests),
    ...(isSpace(r.space) ? { space: r.space, spaceBy: r.space_by === "person" ? ("person" as const) : ("rule" as const) } : {}),
    courseSubject: str(r.course_subject),
    courseUrl: str(r.course_url),
  };
}

function toRef(r: Row): InterviewRef {
  return {
    id: String(r.id),
    company: String(r.company ?? ""),
    kind: isKind(r.kind) ? r.kind : ("other" as InterviewKind),
    title: str(r.title),
    heldOn: String(r.held_on ?? "").slice(0, 10),
    language: str(r.language),
  };
}

export function toReview(r: Row): Review {
  return {
    exerciseId: String(r.exercise_id),
    status: isReviewStatus(r.status) ? r.status : DEFAULT_STATUS,
    reviewedAt: str(r.reviewed_at),
    reviewCount: num(r.review_count) ?? 0,
    modelAnswer: str(r.model_answer),
    notes: str(r.notes),
  };
}

function toTagRow(r: Row): TagRow {
  return { exerciseId: String(r.exercise_id), tag: String(r.tag), label: str(r.label), mode: r.mode === "removed" ? "removed" : "added" };
}

export async function readBank(sb: SupabaseClient, now = new Date()): Promise<BankRead> {
  const [interviews, linked, answers, reviews, tags, profile, passages, courses] = await Promise.all([
    readAll(sb, "interview", "id,company,kind,title,held_on,language"),
    readAll(sb, "interview_exercise", EXERCISE_COLS + SPACE_COLS + COURSE_LINK_COLS),
    readAll(sb, "interview_answer", "id,exercise_id"),
    readAll(sb, "interview_review", REVIEW_COLS),
    readAll(sb, "interview_tag", "id,exercise_id,tag,label,mode"),
    sb.from("apply_profile").select("data").maybeSingle(),
    readAll(sb, "training_review", TRAINING_REVIEW_COLS),
    readCourses(sb).catch(() => ({ available: false, courses: [] as Course[] })),
  ]);
  // Base sans la 224 (puis sans la 221) : les colonnes manquantes (42703) tombent une à une.
  const spaced = linked.error?.code === "42703" ? await readAll(sb, "interview_exercise", EXERCISE_COLS + SPACE_COLS) : linked;
  const exercises = spaced.error?.code === "42703" ? await readAll(sb, "interview_exercise", EXERCISE_COLS) : spaced;
  const base = interviews.error ?? exercises.error ?? answers.error;
  if (base) {
    if (isMissing(base)) return { available: false };
    throw new Error(QUESTIONS_UNAVAILABLE);
  }
  const state = reviews.error ?? tags.error;
  if (state && !isMissing(state)) throw new Error(QUESTIONS_UNAVAILABLE);
  if (passages.error && !isMissing(passages.error)) throw new Error(QUESTIONS_UNAVAILABLE);
  const trainingAvailable = !passages.error && exercises === spaced;
  const passageRows = passages.error ? [] : passages.rows.map(toReviewRow);
  const today = trainingDay(now);
  const answerCounts: Record<string, number> = {};
  for (const a of answers.rows) answerCounts[String(a.exercise_id)] = (answerCounts[String(a.exercise_id)] ?? 0) + 1;
  // Le profil candidat est facultatif : illisible ou absent, la banque se range sans lui.
  const languages = profile.error ? [] : cleanProfile((profile.data as Row | null)?.data ?? {}).skills.programming_languages;
  return {
    available: true,
    questions: buildBank({
      interviews: interviews.rows.map(toRef),
      exercises: exercises.rows.map(toSource),
      reviews: state ? [] : reviews.rows.map(toReview),
      tagRows: state ? [] : tags.rows.map(toTagRow),
      answerCounts,
      passages: passageRows,
      today,
    }),
    stateAvailable: !state,
    profileLanguages: languages,
    trainingAvailable,
    passages: passageRows,
    today,
    coursesAvailable: courses.available && linked === spaced,
    courses: courses.courses,
  };
}

/**
 * Les passages seuls, et le jour d'entraînement (Leviers › Vues en vrai) : sans la banque entière, la
 * lecture la plus lourde de l'app (chantier perf-donnees, 27/11). Illisibles ou base sans la 221 :
 * aucun, comme quand la banque dit l'entraînement indisponible.
 */
export async function readPassages(sb: SupabaseClient, now = new Date()): Promise<{ passages: ReturnType<typeof toReviewRow>[]; today: string }> {
  const r = await readAll(sb, "training_review", TRAINING_REVIEW_COLS);
  return { passages: r.error ? [] : r.rows.map(toReviewRow), today: trainingDay(now) };
}

/** Les réponses gardées de quelques questions (la fiche, une série d'entraînement). */
export async function readAnswers(sb: SupabaseClient, exerciseIds: string[]): Promise<Record<string, QuestionAnswer[]>> {
  const out: Record<string, QuestionAnswer[]> = {};
  if (exerciseIds.length === 0) return out;
  const { data, error } = await sb
    .from("interview_answer")
    .select("id,exercise_id,label,language,code,note,created_at")
    .in("exercise_id", exerciseIds.slice(0, 200))
    .order("created_at");
  if (error) throw new Error(QUESTIONS_UNAVAILABLE);
  for (const r of (data ?? []) as Row[]) {
    const id = String(r.exercise_id);
    (out[id] ??= []).push({ id: String(r.id), label: str(r.label), language: str(r.language) ?? "python", code: String(r.code ?? ""), note: str(r.note) });
  }
  return out;
}

/** Une révision : l'état choisi, maintenant, une de plus (`interview_review_mark`). */
export async function markReview(sb: SupabaseClient, exerciseId: string, status: ReviewStatus): Promise<Pick<Review, "status" | "reviewedAt" | "reviewCount">> {
  const { data, error } = await sb.rpc("interview_review_mark", { p_exercise_id: exerciseId, p_status: status });
  if (error) throw failure(error);
  const row = (Array.isArray(data) ? data[0] : data) as Row | undefined;
  return {
    status: isReviewStatus(row?.status) ? row.status : status,
    reviewedAt: str(row?.reviewed_at),
    reviewCount: num(row?.review_count) ?? 1,
  };
}

/** La réponse modèle ou les notes d'une question, écrites par la personne. */
export async function saveReviewText(
  sb: SupabaseClient,
  userId: string,
  exerciseId: string,
  field: "modelAnswer" | "notes",
  value: string | null,
): Promise<Review> {
  const column = field === "modelAnswer" ? "model_answer" : "notes";
  const { data, error } = await sb
    .from("interview_review")
    .upsert({ user_id: userId, exercise_id: exerciseId, [column]: value }, { onConflict: "user_id,exercise_id" })
    .select(REVIEW_COLS)
    .single();
  if (error) throw failure(error);
  return toReview(data as Row);
}

/**
 * Une compétence d'une question, dans l'état voulu par la personne : posée (`added`), retirée
 * (`removed`, pour une proposition des règles) ou effacée (`none` : la proposition revient, ou
 * la compétence qu'elle avait posée disparaît).
 */
export async function setTag(
  sb: SupabaseClient,
  userId: string,
  exerciseId: string,
  tag: string,
  label: string | null,
  state: TagState,
): Promise<void> {
  if (state === "none") {
    const { error } = await sb.from("interview_tag").delete().eq("exercise_id", exerciseId).eq("tag", tag);
    if (error) throw failure(error);
    return;
  }
  const { error } = await sb
    .from("interview_tag")
    .upsert({ user_id: userId, exercise_id: exerciseId, tag, label, mode: state }, { onConflict: "user_id,exercise_id,tag" });
  if (error) throw failure(error);
}
