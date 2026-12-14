/**
 * Entretiens en base (migration 142). Le client est injecté (cookies du compte, ou la session
 * du compte ouverte par le script d'import) : la RLS ne rend et n'accepte que ses lignes, et le
 * bucket `interview-files` que son dossier. Les captures se lisent par URL signée courte.
 *
 * Tables absentes (la 142 n'est pas appliquée) : `{ available: false }` à la lecture, et
 * « pas encore disponibles » à l'écriture — jamais une panne de l'écran.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { AnswerInput, AttemptInput, ExerciseInput, ResourceInput } from "./input";
import {
  CAPTURE_BUCKET,
  PROSE_LANGUAGE,
  capturePath,
  isAttemptStatus,
  isDifficulty,
  isKind,
  isOutcome,
  isTestStatus,
  type Answer,
  type Attempt,
  type Capture,
  type CaptureMime,
  type Exercise,
  type Interview,
  type InterviewFields,
  type InterviewRecord,
  type InterviewSummary,
  type Resource,
  type TestResult,
} from "./model";
import { NOTHING_SPOKEN, toReference, toTranscript, type Reference, type Spoken } from "./transcript";

export const INTERVIEWS_UNAVAILABLE = "Les entretiens ne sont pas encore disponibles. Réessaie plus tard.";
/** Durée de vie d'une URL de capture : le temps de la regarder. */
export const CAPTURE_URL_SECONDS = 300;

export type Read<T> = { available: true; value: T } | { available: false };

type Row = Record<string, unknown>;

function isMissing(error: { code?: string }): boolean {
  return error.code === "PGRST205" || error.code === "42P01" || error.code === "PGRST202" || error.code === "42883";
}

export const WRITE_FAILED = "L'enregistrement n'a pas abouti. Réessaie.";

/**
 * Les refus de la base, dans les mots de l'écran — jamais le message brut de Postgres (anglais,
 * noms de contraintes). Le code seul part au journal du serveur, jamais un contenu.
 */
function failure(error: { code?: string; message: string }): Error {
  if (isMissing(error)) return new Error(INTERVIEWS_UNAVAILABLE);
  if (/interview_file_cap/.test(error.message)) return new Error("200 captures au plus : supprime celles dont tu n'as plus besoin.");
  if (/interview_cap/.test(error.message)) return new Error("500 entretiens au plus : supprime les plus anciens.");
  if (/_cap:/.test(error.message)) return new Error("Tu as atteint le nombre maximal pour cette fiche : supprime ce qui ne sert plus.");
  if (/interview_application_owner/.test(error.message)) return new Error("Cette candidature n'existe plus.");
  if (error.code === "23514") return new Error("Un champ est trop long ou n'a pas la forme attendue.");
  console.warn("[kairo/entretiens] écriture refusée :", error.code ?? "sans code");
  return new Error(WRITE_FAILED);
}

const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
const num = (v: unknown): number | null => (typeof v === "number" ? v : null);
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

const INTERVIEW_COLS =
  "id,application_id,company,role,title,kind,held_on,platform,language,duration_minutes,outcome,notes,takeaways,created_at,updated_at";
const EXERCISE_COLS =
  "id,interview_id,position,title,difficulty,format,summary,statement,rules,pitfalls,to_practice,signature,starter_code,oral_prompt,tests,time_limit_minutes";
const ANSWER_COLS = "id,exercise_id,label,language,code,note,recorded_at,created_at";
const CAPTURE_COLS = "id,interview_id,exercise_id,storage_path,mime,bytes,caption,captured_at,position";
const RESOURCE_COLS = "id,interview_id,exercise_id,title,url,note,position";
// Jamais `raw` (l'export d'origine) : il est gardé pour les LLM, il ne part pas au navigateur.
const TRANSCRIPT_COLS =
  "id,started_at,duration_seconds,lines,summary,interview_moment(id,kind,title,from_line,to_line,exercise_id)";
const REFERENCE_COLS = "exercise_id,status,body,error,retry_at,requested_at,interview_exercise!inner(interview_id)";
const ATTEMPT_COLS =
  "id,exercise_id,started_at,finished_at,elapsed_seconds,time_limit_seconds,code,tests,status,passed,failed,output,results,created_at";

export function toInterview(r: Row): Interview {
  return {
    id: String(r.id),
    applicationId: str(r.application_id),
    prepRoundKey: str(r.prep_round_key),
    company: String(r.company ?? ""),
    role: str(r.role),
    title: str(r.title),
    kind: isKind(r.kind) ? r.kind : "other",
    heldOn: String(r.held_on ?? "").slice(0, 10),
    platform: str(r.platform),
    language: str(r.language),
    durationMinutes: num(r.duration_minutes),
    outcome: isOutcome(r.outcome) ? r.outcome : "pending",
    notes: str(r.notes),
    takeaways: str(r.takeaways),
    createdAt: String(r.created_at ?? ""),
    updatedAt: String(r.updated_at ?? ""),
  };
}

export function toExercise(r: Row): Exercise {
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
    timeLimitMinutes: num(r.time_limit_minutes),
    readyAt: str(r.ready_at),
  };
}

function toAnswer(r: Row): Answer {
  return {
    id: String(r.id),
    exerciseId: String(r.exercise_id),
    label: str(r.label),
    language: str(r.language) ?? "python",
    code: String(r.code ?? ""),
    note: str(r.note),
    recordedAt: str(r.recorded_at),
    createdAt: String(r.created_at ?? ""),
  };
}

function toCapture(r: Row): Capture {
  return {
    id: String(r.id),
    interviewId: String(r.interview_id),
    exerciseId: str(r.exercise_id),
    path: String(r.storage_path),
    mime: (str(r.mime) ?? "image/jpeg") as CaptureMime,
    bytes: num(r.bytes) ?? 0,
    caption: str(r.caption),
    capturedAt: str(r.captured_at),
    position: num(r.position) ?? 0,
  };
}

function toResource(r: Row): Resource {
  return {
    id: String(r.id),
    interviewId: String(r.interview_id),
    exerciseId: str(r.exercise_id),
    title: String(r.title ?? ""),
    url: String(r.url ?? ""),
    note: str(r.note),
    position: num(r.position) ?? 0,
  };
}

/** Un essai lu en base ; `prep_attempt` (143) le range sous `exercise_key` au lieu de `exercise_id`. */
export function toAttempt(r: Row, exerciseColumn: "exercise_id" | "exercise_key" = "exercise_id"): Attempt {
  const results: TestResult[] = Array.isArray(r.results)
    ? (r.results as Row[]).flatMap((x): TestResult[] =>
        typeof x?.name === "string" && isTestStatus(x.status) ? [{ name: x.name, status: x.status, message: str(x.message) }] : [],
      )
    : [];
  return {
    id: String(r.id),
    exerciseId: String(r[exerciseColumn]),
    startedAt: String(r.started_at),
    finishedAt: String(r.finished_at),
    elapsedSeconds: num(r.elapsed_seconds) ?? 0,
    timeLimitSeconds: num(r.time_limit_seconds),
    code: String(r.code ?? ""),
    tests: str(r.tests),
    status: isAttemptStatus(r.status) ? r.status : "error",
    passed: num(r.passed) ?? 0,
    failed: num(r.failed) ?? 0,
    output: str(r.output),
    results,
    createdAt: String(r.created_at ?? ""),
  };
}

function interviewRow(f: Partial<InterviewFields>): Row {
  const row: Row = {};
  if (f.company !== undefined) row.company = f.company;
  if (f.role !== undefined) row.role = f.role;
  if (f.title !== undefined) row.title = f.title;
  if (f.kind !== undefined) row.kind = f.kind;
  if (f.heldOn !== undefined) row.held_on = f.heldOn;
  if (f.platform !== undefined) row.platform = f.platform;
  if (f.language !== undefined) row.language = f.language;
  if (f.durationMinutes !== undefined) row.duration_minutes = f.durationMinutes;
  if (f.outcome !== undefined) row.outcome = f.outcome;
  if (f.notes !== undefined) row.notes = f.notes;
  return row;
}

function exerciseRow(f: Partial<ExerciseInput>): Row {
  const row: Row = {};
  if (f.title !== undefined) row.title = f.title;
  if (f.difficulty !== undefined) row.difficulty = f.difficulty;
  if (f.format !== undefined) row.format = f.format;
  if (f.summary !== undefined) row.summary = f.summary;
  if (f.statement !== undefined) row.statement = f.statement;
  if (f.rules !== undefined) row.rules = f.rules;
  if (f.pitfalls !== undefined) row.pitfalls = f.pitfalls;
  if (f.toPractice !== undefined) row.to_practice = f.toPractice;
  if (f.signature !== undefined) row.signature = f.signature;
  if (f.starterCode !== undefined) row.starter_code = f.starterCode;
  if (f.oralPrompt !== undefined) row.oral_prompt = f.oralPrompt;
  if (f.timeLimitMinutes !== undefined) row.time_limit_minutes = f.timeLimitMinutes;
  return row;
}

/* ------------------------------- Lectures ------------------------------- */

export async function readInterviews(sb: SupabaseClient): Promise<Read<InterviewSummary[]>> {
  const { data, error } = await sb
    .from("interview")
    .select(`${INTERVIEW_COLS},interview_exercise(count)`)
    .order("held_on", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(500);
  if (error) {
    if (isMissing(error)) return { available: false };
    throw failure(error);
  }
  return {
    available: true,
    value: ((data ?? []) as Row[]).map((r) => {
      const count = Array.isArray(r.interview_exercise) ? num((r.interview_exercise[0] as Row | undefined)?.count) : null;
      return { ...toInterview(r), exerciseCount: count ?? 0 };
    }),
  };
}

export async function readInterview(sb: SupabaseClient, id: string): Promise<Read<InterviewRecord | null>> {
  const [one, exercises, captures, resources] = await Promise.all([
    sb.from("interview").select(INTERVIEW_COLS).eq("id", id).maybeSingle(),
    sb.from("interview_exercise").select(`${EXERCISE_COLS},interview_answer(${ANSWER_COLS})`).eq("interview_id", id).order("position"),
    sb.from("interview_file").select(CAPTURE_COLS).eq("interview_id", id).order("position"),
    sb.from("interview_resource").select(RESOURCE_COLS).eq("interview_id", id).order("position"),
  ]);
  for (const res of [one, exercises, captures, resources]) {
    if (res.error) {
      if (isMissing(res.error)) return { available: false };
      throw failure(res.error);
    }
  }
  if (!one.data) return { available: true, value: null };
  const exRows = (exercises.data ?? []) as Row[];
  return {
    available: true,
    value: {
      interview: toInterview(one.data as Row),
      exercises: exRows.map(toExercise),
      answers: exRows
        .flatMap((r) => (Array.isArray(r.interview_answer) ? (r.interview_answer as Row[]) : []))
        .map(toAnswer)
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
      captures: ((captures.data ?? []) as Row[]).map(toCapture),
      resources: ((resources.data ?? []) as Row[]).map(toResource),
    },
  };
}

/**
 * La Transcription et les Réponses de référence d'un entretien (249). Une base sans la 249 rend
 * « rien », une lecture qui échoue le dit (`failed`) : dans les deux cas la fiche s'affiche.
 */
export async function readSpoken(sb: SupabaseClient, interviewId: string): Promise<Spoken> {
  const [transcripts, references] = await Promise.all([
    sb.from("interview_transcript").select(TRANSCRIPT_COLS).eq("interview_id", interviewId).order("started_at").limit(20),
    sb.from("interview_reference").select(REFERENCE_COLS).eq("interview_exercise.interview_id", interviewId),
  ]);
  const errors = [transcripts.error, references.error].filter((e) => e !== null);
  if (errors.some(isMissing)) return NOTHING_SPOKEN;
  for (const e of errors) console.warn("[kairo/entretiens] transcription illisible :", e.code ?? "sans code");
  return {
    transcripts: ((transcripts.data ?? []) as Row[]).map(toTranscript).filter((t) => t.lines.length > 0),
    references: ((references.data ?? []) as Row[]).map(toReference),
    canAsk: !references.error,
    failed: errors.length > 0,
  };
}

export async function readReferences(sb: SupabaseClient, interviewId: string): Promise<Reference[]> {
  const { data, error } = await sb.from("interview_reference").select(REFERENCE_COLS).eq("interview_exercise.interview_id", interviewId);
  if (error) throw failure(error);
  return ((data ?? []) as Row[]).map(toReference);
}

export async function readAttempts(sb: SupabaseClient, exerciseId: string): Promise<Attempt[]> {
  const { data, error } = await sb
    .from("interview_attempt")
    .select(ATTEMPT_COLS)
    .eq("exercise_id", exerciseId)
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) throw failure(error);
  return ((data ?? []) as Row[]).map((r) => toAttempt(r));
}

/** URL signées courtes des captures demandées (celles du compte : la politique du bucket le tient). */
export async function signCaptures(sb: SupabaseClient, paths: string[]): Promise<Record<string, string>> {
  if (paths.length === 0) return {};
  const { data, error } = await sb.storage.from(CAPTURE_BUCKET).createSignedUrls(paths.slice(0, 200), CAPTURE_URL_SECONDS);
  if (error) throw new Error("Les captures n'ont pas pu être affichées. Recharge la page.");
  const urls: Record<string, string> = {};
  for (const s of data ?? []) if (s.path && s.signedUrl && !s.error) urls[s.path] = s.signedUrl;
  return urls;
}

/* ------------------------------- Écritures ------------------------------- */

export async function insertInterview(sb: SupabaseClient, fields: InterviewFields, applicationId: string | null): Promise<Interview> {
  const { data, error } = await sb
    .from("interview")
    .insert({ ...interviewRow(fields), application_id: applicationId })
    .select(INTERVIEW_COLS)
    .single();
  if (error) throw failure(error);
  return toInterview(data as Row);
}

export async function updateInterview(
  sb: SupabaseClient,
  id: string,
  patch: Partial<InterviewFields> & { takeaways?: string | null; applicationId?: string | null },
): Promise<Interview> {
  const row = interviewRow(patch);
  if (patch.takeaways !== undefined) row.takeaways = patch.takeaways;
  if (patch.applicationId !== undefined) row.application_id = patch.applicationId;
  const { data, error } = await sb.from("interview").update(row).eq("id", id).select(INTERVIEW_COLS).single();
  if (error) throw failure(error);
  return toInterview(data as Row);
}

/** Retire des objets du bucket ; une panne du stockage arrête tout (rien n'est effacé à moitié). */
async function removeObjects(sb: SupabaseClient, paths: string[]): Promise<void> {
  if (paths.length === 0) return;
  const { error } = await sb.storage.from(CAPTURE_BUCKET).remove(paths);
  if (error) throw new Error("Les captures n'ont pas pu être retirées. Réessaie.");
}

async function capturePaths(sb: SupabaseClient, column: "interview_id" | "exercise_id" | "id", value: string): Promise<string[]> {
  const { data, error } = await sb.from("interview_file").select("storage_path").eq(column, value);
  if (error) throw failure(error);
  return ((data ?? []) as Row[]).map((r) => String(r.storage_path));
}

/** L'entretien et tout ce qui lui appartient — captures d'abord retirées du stockage. */
export async function deleteInterview(sb: SupabaseClient, id: string): Promise<void> {
  await removeObjects(sb, await capturePaths(sb, "interview_id", id));
  const { error } = await sb.from("interview").delete().eq("id", id);
  if (error) throw failure(error);
}

export async function insertExercise(sb: SupabaseClient, interviewId: string, fields: ExerciseInput, position: number): Promise<Exercise> {
  const { data, error } = await sb
    .from("interview_exercise")
    .insert({ ...exerciseRow(fields), interview_id: interviewId, position })
    .select(EXERCISE_COLS)
    .single();
  if (error) throw failure(error);
  return toExercise(data as Row);
}

export async function updateExercise(
  sb: SupabaseClient,
  id: string,
  patch: Partial<ExerciseInput> & { tests?: string | null },
): Promise<Exercise> {
  const row = exerciseRow(patch);
  if (patch.tests !== undefined) row.tests = patch.tests;
  const { data, error } = await sb.from("interview_exercise").update(row).eq("id", id).select(EXERCISE_COLS).single();
  if (error) throw failure(error);
  return toExercise(data as Row);
}

export async function deleteExercise(sb: SupabaseClient, id: string): Promise<void> {
  await removeObjects(sb, await capturePaths(sb, "exercise_id", id));
  const { error } = await sb.from("interview_exercise").delete().eq("id", id);
  if (error) throw failure(error);
}

/** `oral` : une réponse dite, gardée en prose ; sinon du code (langage par défaut de la base). */
export async function insertAnswer(sb: SupabaseClient, exerciseId: string, input: AnswerInput, oral = false): Promise<Answer> {
  const { data, error } = await sb
    .from("interview_answer")
    .insert({ exercise_id: exerciseId, label: input.label, code: input.code, note: input.note, ...(oral ? { language: PROSE_LANGUAGE } : {}) })
    .select(ANSWER_COLS)
    .single();
  if (error) throw failure(error);
  return toAnswer(data as Row);
}

/** Demande la Réponse de référence d'un exercice : la base vérifie l'abonnement, le worker l'écrit. */
export async function requestReference(sb: SupabaseClient, exerciseId: string, again: boolean): Promise<void> {
  const { error } = await sb.rpc("interview_reference_request", { p_exercises: [exerciseId], p_again: again });
  if (!error) return;
  if (error.code === "54000") throw new Error("Trop de demandes d'un coup. Réessaie dans quelques minutes.");
  if (error.code === "42501") throw new Error("Les réponses sont réservées aux comptes abonnés.");
  throw failure(error);
}

/** Retire la transcription et ses moments ; les exercices et leurs réponses restent. */
export async function deleteTranscript(sb: SupabaseClient, id: string): Promise<void> {
  const { error } = await sb.from("interview_transcript").delete().eq("id", id);
  if (error) throw failure(error);
}

export async function deleteAnswer(sb: SupabaseClient, id: string): Promise<void> {
  const { error } = await sb.from("interview_answer").delete().eq("id", id);
  if (error) throw failure(error);
}

export async function insertResource(sb: SupabaseClient, interviewId: string, input: ResourceInput, position: number): Promise<Resource> {
  const { data, error } = await sb
    .from("interview_resource")
    .insert({ interview_id: interviewId, title: input.title, url: input.url, note: input.note, position })
    .select(RESOURCE_COLS)
    .single();
  if (error) throw failure(error);
  return toResource(data as Row);
}

export async function deleteResource(sb: SupabaseClient, id: string): Promise<void> {
  const { error } = await sb.from("interview_resource").delete().eq("id", id);
  if (error) throw failure(error);
}

/**
 * Enregistre une capture AVANT son fichier : la base fixe son chemin, et le bucket n'accepte un
 * objet qu'à ce chemin. Le navigateur dépose ensuite l'image sous sa session.
 */
export async function insertCapture(
  sb: SupabaseClient,
  userId: string,
  input: { interviewId: string; exerciseId: string | null; mime: CaptureMime; bytes: number; caption: string | null; position: number },
): Promise<Capture> {
  const id = crypto.randomUUID();
  const { data, error } = await sb
    .from("interview_file")
    .insert({
      id,
      interview_id: input.interviewId,
      exercise_id: input.exerciseId,
      storage_path: capturePath(userId, input.interviewId, id, input.mime),
      mime: input.mime,
      bytes: input.bytes,
      caption: input.caption,
      position: input.position,
    })
    .select(CAPTURE_COLS)
    .single();
  if (error) throw failure(error);
  return toCapture(data as Row);
}

export async function deleteCapture(sb: SupabaseClient, id: string): Promise<void> {
  await removeObjects(sb, await capturePaths(sb, "id", id));
  const { error } = await sb.from("interview_file").delete().eq("id", id);
  if (error) throw failure(error);
}

export async function insertAttempt(sb: SupabaseClient, exerciseId: string, a: AttemptInput): Promise<Attempt> {
  const { data, error } = await sb
    .from("interview_attempt")
    .insert({
      exercise_id: exerciseId,
      started_at: a.startedAt,
      finished_at: a.finishedAt,
      elapsed_seconds: a.elapsedSeconds,
      time_limit_seconds: a.timeLimitSeconds,
      code: a.code,
      tests: a.tests,
      status: a.status,
      passed: a.passed,
      failed: a.failed,
      output: a.output,
      results: a.results,
    })
    .select(ATTEMPT_COLS)
    .single();
  if (error) throw failure(error);
  return toAttempt(data as Row);
}

export async function deleteAttempt(sb: SupabaseClient, id: string): Promise<void> {
  const { error } = await sb.from("interview_attempt").delete().eq("id", id);
  if (error) throw failure(error);
}
