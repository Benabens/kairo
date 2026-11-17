/**
 * Saisie dans la page Entretiens (migration 142) par le MCP — sous le jeton du compte (RLS + paywall),
 * jamais en service_role.
 *
 * Les règles de SAISIE sont celles de l'app, copiées telles quelles (`npm run sync:interviews` →
 * `generated/interview-input.ts`, témoin `saisie.test.mts`) : `parseInterviewInput`,
 * `parseExerciseInput`, `parseAnswerInput` (nettoyage, bornes, défauts) et les valeurs du modèle
 * (types, résultats, difficultés). Ce module n'ajoute que ce que l'app fait dans ses actions
 * serveur et son import (`interviews/db.ts`, `import-write.ts`) : les lignes écrites, les refus de la
 * base dans les mots de l'écran, et l'IDEMPOTENCE (id stable + `import_key`, comme l'import).
 *
 * Ce que la personne a écrit n'est jamais remplacé par le MCP : notes et « ce que j'en retiens »
 * s'ajoutent à la suite. Les notes sont lues ici pour être complétées, jamais renvoyées ni journalisées.
 */
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { KairoError } from "../core/errors.js";
import { stableUuid, writeError } from "./ecritures.js";
import * as appInput from "./generated/interview-input.js";
import { lireOuAbsent } from "./lecture.js";
import { companyKey } from "./ressources.js";

// ------------------------------------------------------------ règles de l'app (façade typée)

export type InterviewKind = "online_test" | "phone_screen" | "technical" | "behavioral" | "case_study" | "final_round" | "other";
export type Outcome = "pending" | "passed" | "rejected" | "no_news" | "cancelled";
export type Difficulty = "easy" | "medium" | "hard";

export const INTERVIEW_KINDS = appInput.INTERVIEW_KINDS as readonly InterviewKind[] as [InterviewKind, ...InterviewKind[]];
export const OUTCOMES = appInput.OUTCOMES as readonly Outcome[] as [Outcome, ...Outcome[]];
export const DIFFICULTIES = appInput.DIFFICULTIES as readonly Difficulty[] as [Difficulty, ...Difficulty[]];
export const KIND_LABELS = appInput.KIND_LABELS as Record<InterviewKind, string>;
export const OUTCOME_LABELS = appInput.OUTCOME_LABELS as Record<Outcome, string>;
export const DIFFICULTY_LABELS = appInput.DIFFICULTY_LABELS as Record<Difficulty, string>;
/** Langage d'une réponse quand rien ne le dit (défaut de `interview_answer.language`). */
export const DEFAULT_ANSWER_LANGUAGE = appInput.DEFAULT_ANSWER_LANGUAGE as string;
/** Une réponse ORALE gardée en prose. */
export const PROSE_LANGUAGE = appInput.PROSE_LANGUAGE as string;

type Parsed<T> = { ok: true; value: T } | { ok: false; errors: Record<string, string | undefined> };

export interface InterviewFields {
  company: string;
  role: string | null;
  title: string | null;
  kind: InterviewKind;
  heldOn: string;
  platform: string | null;
  language: string | null;
  durationMinutes: number | null;
  outcome: Outcome;
  notes: string | null;
}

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
  starterCode: string | null;
  oralPrompt: string | null;
  timeLimitMinutes: number | null;
}

export interface AnswerFields {
  label: string | null;
  code: string;
  note: string | null;
}

/** Le premier refus de la saisie, dans les mots de l'app → `entree_invalide` ; sinon la valeur nettoyée. */
function accepted<T>(parsed: Parsed<T>): T {
  if (parsed.ok) return parsed.value;
  const first = Object.values(parsed.errors).find((e): e is string => typeof e === "string");
  throw new KairoError("entree_invalide", first ?? "Vérifie les champs.");
}

export const parseInterview = (input: Record<string, unknown>): InterviewFields =>
  accepted(appInput.parseInterviewInput(input) as Parsed<InterviewFields>);
export const parseExercise = (input: Record<string, unknown>): ExerciseFields =>
  accepted(appInput.parseExerciseInput(input) as Parsed<ExerciseFields>);
export const parseAnswer = (input: Record<string, unknown>): AnswerFields =>
  accepted(appInput.parseAnswerInput(input) as Parsed<AnswerFields>);
/** Texte libre de l'app : bords nettoyés, vide → null, borné. */
export const prose = appInput.prose as (v: unknown, max: number) => string | null;

// Captures (`interviews/captures.ts` et `model.ts` de l'app) : une vraie image lue à ses octets.
export type CaptureMime = "image/jpeg" | "image/png" | "image/webp";
export const CAPTURE_MIMES = appInput.CAPTURE_MIMES as readonly CaptureMime[] as [CaptureMime, ...CaptureMime[]];
export const CAPTURE_MAX_BYTES = appInput.CAPTURE_MAX_BYTES as number;
export const CAPTURE_BUCKET = appInput.CAPTURE_BUCKET as string;
/** Le type d'une image d'après ses premiers octets, ou null. */
export const sniffImage = appInput.sniffImage as (head: Uint8Array) => CaptureMime | null;
/** Pourquoi l'app refuserait ce fichier (type annoncé ≠ contenu, plus de 5 Mo), ou null. */
export const captureProblem = appInput.captureProblem as (
  file: { name: string; size: number; type: string },
  head: Uint8Array,
) => string | null;
/** Le chemin imposé par la base (`interview_file_path_check`). */
export const capturePath = appInput.capturePath as (userId: string, interviewId: string, captureId: string, mime: CaptureMime) => string;

// ------------------------------------------------------------ clés d'idempotence

/** Clé d'un intitulé : même normalisation que celle d'une entreprise (casse, accents, ponctuation). */
export const titleKey = (t: string | null | undefined): string => companyKey(t ?? "");

/** Clé d'import admise par la base (`*_import_key_check`) : `mcp:` + empreinte des parties. */
export function mcpImportKey(...parts: string[]): string {
  return `mcp:${createHash("sha256").update(parts.join("\u001f")).digest("hex").slice(0, 40)}`;
}

/** L'id stable d'un entretien saisi par le MCP : même entreprise (clé), même jour, même intitulé (clé). */
export function interviewIdentity(userId: string, f: Pick<InterviewFields, "company" | "heldOn" | "title">) {
  const parts = [companyKey(f.company), f.heldOn, titleKey(f.title)];
  return { id: stableUuid(userId, "ajouter_entretien", ...parts), importKey: mcpImportKey("interview", ...parts) };
}

// ------------------------------------------------------------ refus de la base

const PAS_DISPONIBLE = "La page Entretiens n'est pas encore ouverte sur ce compte.";

/** Les refus de la base dans les mots de l'écran (`interviews/db.ts` › `failure`), jamais le message brut. */
export function saisieError(error: { code?: string; message: string }): KairoError {
  const msg = error.message ?? "";
  const detail = { logDetail: `${error.code ?? ""} ${msg}`.trim() };
  if (["PGRST205", "42P01", "PGRST202", "42883"].includes(error.code ?? "")) return new KairoError("indisponible", PAS_DISPONIBLE, detail);
  if (/interview_cap/.test(msg))
    return new KairoError("entree_invalide", "500 entretiens au plus : supprime les plus anciens dans l'app.", detail);
  if (/_cap:/.test(msg)) {
    return new KairoError("entree_invalide", "Tu as atteint le nombre maximal pour cette fiche : supprime ce qui ne sert plus.", detail);
  }
  if (/interview_application_owner/.test(msg)) return new KairoError("introuvable", "Cette candidature n'existe plus.", detail);
  if (error.code === "23514") return new KairoError("entree_invalide", "Un champ est trop long ou n'a pas la forme attendue.", detail);
  return writeError(error);
}

// ------------------------------------------------------------ lectures

export interface SameDayInterview {
  id: string;
  application_id: string | null;
  company: string;
  title: string | null;
  kind: string;
  held_on: string;
}

/** Les entretiens du compte ce jour-là ; `null` = page Entretiens pas encore ouverte. */
export async function interviewsOn(sb: SupabaseClient, day: string): Promise<SameDayInterview[] | null> {
  const lu = await lireOuAbsent<SameDayInterview>(() =>
    sb.from("interview").select("id,application_id,company,title,kind,held_on").eq("held_on", day).limit(200),
  );
  return lu.disponible ? lu.rows : null;
}

export interface ExerciseBrief {
  id: string;
  interview_id: string;
  title: string;
  position: number;
}

export async function exercisesOf(sb: SupabaseClient, interviewId: string): Promise<ExerciseBrief[]> {
  const lu = await lireOuAbsent<ExerciseBrief>(() =>
    sb.from("interview_exercise").select("id,interview_id,title,position").eq("interview_id", interviewId).order("position").limit(1000),
  );
  if (!lu.disponible) throw new KairoError("indisponible", PAS_DISPONIBLE);
  return lu.rows;
}

export async function exerciseById(sb: SupabaseClient, id: string): Promise<ExerciseBrief> {
  const lu = await lireOuAbsent<ExerciseBrief>(() =>
    sb.from("interview_exercise").select("id,interview_id,title,position").eq("id", id).maybeSingle(),
  );
  if (!lu.disponible) throw new KairoError("indisponible", PAS_DISPONIBLE);
  const row = lu.rows[0];
  if (!row) throw new KairoError("introuvable", "Exercice introuvable pour ce compte.");
  return row;
}

/** Les réponses déjà gardées d'un exercice — le code n'est lu que pour éviter un doublon, jamais renvoyé. */
export async function answerCodesOf(sb: SupabaseClient, exerciseId: string): Promise<{ id: string; code: string }[]> {
  const lu = await lireOuAbsent<{ id: string; code: string }>(() =>
    sb.from("interview_answer").select("id,code").eq("exercise_id", exerciseId).limit(2000),
  );
  return lu.rows;
}

/** Ce que `mettre_a_jour_entretien` lit avant d'écrire. `notes` : jamais renvoyées, jamais journalisées. */
export interface InterviewForUpdate {
  id: string;
  application_id: string | null;
  company: string;
  role: string | null;
  title: string | null;
  kind: string;
  held_on: string;
  platform: string | null;
  language: string | null;
  duration_minutes: number | null;
  outcome: string;
  notes: string | null;
  takeaways: string | null;
  updated_at: string;
}

export async function interviewForUpdate(sb: SupabaseClient, id: string): Promise<InterviewForUpdate> {
  const lu = await lireOuAbsent<InterviewForUpdate>(() =>
    sb
      .from("interview")
      .select("id,application_id,company,role,title,kind,held_on,platform,language,duration_minutes,outcome,notes,takeaways,updated_at")
      .eq("id", id)
      .maybeSingle(),
  );
  if (!lu.disponible) throw new KairoError("indisponible", PAS_DISPONIBLE);
  const row = lu.rows[0];
  if (!row) throw new KairoError("introuvable", "Entretien introuvable pour ce compte.");
  return row;
}

/** Les échéances encore ouvertes (non faites) d'une candidature, à partir d'aujourd'hui. */
export async function openEcheancesOf(
  sb: SupabaseClient,
  applicationId: string,
  today: string,
): Promise<{ title: string; kind: string; due_day: string | null }[]> {
  const lu = await lireOuAbsent<{ title: string; kind: string; due_day: string | null; done_at: string | null }>(() =>
    sb.from("echeance").select("id,title,kind,due_day,done_at").eq("application_id", applicationId).limit(200),
  );
  return lu.rows
    .filter((e) => e.done_at === null && (e.kind === "test" || e.kind === "interview") && (e.due_day === null || e.due_day >= today))
    .map(({ title, kind, due_day }) => ({ title, kind, due_day }));
}

// ------------------------------------------------------------ écritures (ligne de l'app)

/** INSERT d'une ligne à id stable : `true` écrite, `false` déjà là (rejeu). */
async function insertOnce(sb: SupabaseClient, table: string, row: Record<string, unknown>): Promise<boolean> {
  const { error } = await sb.from(table).insert(row);
  if (!error) return true;
  if (error.code === "23505") return false;
  throw saisieError(error);
}

/** L'entretien, comme `insertInterview` de l'app (champs nettoyés par sa règle), lien posé à la création. */
export function insertInterview(
  sb: SupabaseClient,
  input: { id: string; importKey: string; fields: InterviewFields; applicationId: string | null },
): Promise<boolean> {
  const f = input.fields;
  return insertOnce(sb, "interview", {
    id: input.id,
    import_key: input.importKey,
    company: f.company,
    role: f.role,
    title: f.title,
    kind: f.kind,
    held_on: f.heldOn,
    platform: f.platform,
    language: f.language,
    duration_minutes: f.durationMinutes,
    outcome: f.outcome,
    notes: f.notes,
    application_id: input.applicationId,
  });
}

/** Un exercice, comme `insertExercise` de l'app (+ clé d'import, comme l'import). */
export function insertExercise(
  sb: SupabaseClient,
  input: {
    id: string;
    importKey: string;
    interviewId: string;
    position: number;
    fields: ExerciseFields;
    /** Espace choisi par la personne (221) ; absent = la règle de la base le pose. */
    space?: "technique" | "fit" | "code" | null;
  },
): Promise<boolean> {
  const f = input.fields;
  return insertOnce(sb, "interview_exercise", {
    id: input.id,
    import_key: input.importKey,
    interview_id: input.interviewId,
    position: input.position,
    title: f.title,
    difficulty: f.difficulty,
    format: f.format,
    summary: f.summary,
    statement: f.statement,
    rules: f.rules,
    pitfalls: f.pitfalls,
    to_practice: f.toPractice,
    signature: f.signature,
    starter_code: f.starterCode,
    oral_prompt: f.oralPrompt,
    time_limit_minutes: f.timeLimitMinutes,
    ...(input.space ? { space: input.space, space_by: "person" } : {}),
  });
}

/** Une réponse, comme l'import (langage toujours posé). */
export function insertAnswer(
  sb: SupabaseClient,
  input: { id: string; importKey: string; exerciseId: string; language: string; fields: AnswerFields },
): Promise<boolean> {
  return insertOnce(sb, "interview_answer", {
    id: input.id,
    import_key: input.importKey,
    exercise_id: input.exerciseId,
    label: input.fields.label,
    language: input.language,
    code: input.fields.code,
    note: input.fields.note,
  });
}

// ------------------------------------------------------------ captures (bucket privé `interview-files`)

export interface CaptureBrief {
  id: string;
  interview_id: string;
  exercise_id: string | null;
  storage_path: string;
  sha256: string | null;
  position: number;
}

/** Les captures déjà enregistrées d'un entretien (jamais leur image) ; `null` = page pas encore ouverte. */
export async function capturesOf(sb: SupabaseClient, interviewId: string): Promise<CaptureBrief[] | null> {
  const lu = await lireOuAbsent<CaptureBrief>(() =>
    sb
      .from("interview_file")
      .select("id,interview_id,exercise_id,storage_path,sha256,position")
      .eq("interview_id", interviewId)
      .order("position")
      .limit(1000),
  );
  return lu.disponible ? lu.rows : null;
}

/** La ligne d'une capture, AVANT son image (la base fixe le chemin, le bucket n'accepte que lui) — comme l'import. */
export function insertCapture(
  sb: SupabaseClient,
  input: {
    id: string;
    importKey: string;
    path: string;
    interviewId: string;
    exerciseId: string | null;
    mime: CaptureMime;
    bytes: number;
    sha256: string;
    caption: string | null;
    position: number;
  },
): Promise<boolean> {
  return insertOnce(sb, "interview_file", {
    id: input.id,
    import_key: input.importKey,
    interview_id: input.interviewId,
    exercise_id: input.exerciseId,
    storage_path: input.path,
    mime: input.mime,
    bytes: input.bytes,
    sha256: input.sha256,
    caption: input.caption,
    position: input.position,
  });
}

/**
 * Dépose l'image au chemin de sa ligne, sous la session du compte (politique du bucket : seulement
 * le chemin d'une capture enregistrée du compte ; jamais remplacée). `already` : elle y est déjà.
 */
export async function uploadCapture(sb: SupabaseClient, path: string, bytes: Uint8Array, mime: CaptureMime): Promise<"ok" | "already"> {
  const { error } = await sb.storage.from(CAPTURE_BUCKET).upload(path, bytes, { contentType: mime, upsert: false });
  if (!error) return "ok";
  const status = String((error as { statusCode?: string | number }).statusCode ?? "");
  if (status === "409" || /already exists|duplicate/i.test(error.message)) return "already";
  throw new KairoError("indisponible", "L'image n'a pas pu être déposée dans tes captures : réessaie, ou ajoute-la depuis l'app.", {
    logDetail: `storage ${status} ${error.message}`.trim(),
  });
}

/** Retire une ligne de capture dont l'image n'a pas pu être déposée (comme l'import) ; une erreur ici est tue. */
export async function forgetCapture(sb: SupabaseClient, id: string): Promise<void> {
  await sb.from("interview_file").delete().eq("id", id);
}

/** UPDATE de l'entretien conditionné par `updated_at` (modifié ailleurs → `conflit`, rien d'écrit) ; rend le nouveau. */
export async function updateInterview(
  sb: SupabaseClient,
  id: string,
  expectedUpdatedAt: string,
  patch: Record<string, unknown>,
): Promise<string | undefined> {
  const { data, error } = await sb.from("interview").update(patch).eq("id", id).eq("updated_at", expectedUpdatedAt).select("id,updated_at");
  if (error) throw saisieError(error);
  const rows = (data ?? []) as { updated_at?: string }[];
  if (rows.length === 0) {
    throw new KairoError("conflit", "Cet entretien vient d'être modifié ailleurs : relis-le puis réessaie.");
  }
  return rows[0]?.updated_at || undefined;
}
