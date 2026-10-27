/**
 * Import d'une base locale — l'ÉCRITURE du plan (`import.ts`) dans un compte, sous SA session
 * (le client `sb` porte son jeton : la RLS et les règles du bucket s'appliquent comme dans l'app).
 *
 * Rejouable sans risque : chaque ligne porte sa clé d'import (unique par compte) et n'est écrite
 * que si elle manque — ce que la personne a modifié depuis dans Kairo n'est jamais remplacé.
 * Une capture : sa ligne d'abord (la base fixe le chemin), puis son image ; un dépôt refusé
 * retire la ligne (jamais de capture sans image). Le dossier lu et le bucket sont injectés.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { parseCompanyProcesses, processOf } from "../company-process";
import { captureProblem } from "./captures";
import type { ImportPlan } from "./import";
import { capturePath, DEFAULT_ANSWER_LANGUAGE, type CaptureMime } from "./model";

export interface LocalFolder {
  /** Le contenu d'un fichier du dossier importé (chemin relatif), ou null s'il manque. */
  read(path: string): Promise<Uint8Array | null>;
}

export interface CaptureBucket {
  /** Dépose sans remplacer : « exists » si l'objet est déjà là. */
  upload(path: string, bytes: Uint8Array, mime: CaptureMime): Promise<"ok" | "exists" | "failed">;
}

export interface ImportReport {
  interviewId: string;
  exercises: number;
  answers: number;
  resources: number;
  captures: { uploaded: number; already: number; skipped: number };
  /** L'entreprise notée « en process » (migration 126) : ajoutée, déjà là, ou non demandé. */
  process: "added" | "already" | "skipped";
  warnings: string[];
}

type Row = Record<string, unknown>;

function fail(what: string, error: { message: string }): never {
  throw new Error(`${what} : ${error.message}`);
}

/** Insère les lignes absentes (clé d'import), puis rend l'identifiant de chaque clé. */
async function ensure(sb: SupabaseClient, table: string, rows: Row[]): Promise<Map<string, string>> {
  const ids = new Map<string, string>();
  if (rows.length === 0) return ids;
  const { error } = await sb.from(table).upsert(rows, { onConflict: "user_id,import_key", ignoreDuplicates: true });
  if (error) fail(table, error);
  const keys = rows.map((r) => String(r.import_key));
  const { data, error: readError } = await sb.from(table).select("id,import_key").in("import_key", keys);
  if (readError) fail(table, readError);
  for (const r of (data ?? []) as Row[]) ids.set(String(r.import_key), String(r.id));
  return ids;
}

async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes as BufferSource);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function writePlan(
  sb: SupabaseClient,
  userId: string,
  plan: ImportPlan,
  folder: LocalFolder,
  bucket: CaptureBucket,
  opts: { markProcess: boolean },
): Promise<ImportReport> {
  const warnings = [...plan.warnings];
  const iv = plan.interview;

  const interviewIds = await ensure(sb, "interview", [{
    user_id: userId,
    import_key: iv.importKey,
    company: iv.company,
    role: iv.role,
    title: iv.title,
    kind: iv.kind,
    held_on: iv.heldOn,
    platform: iv.platform,
    language: iv.language,
    duration_minutes: iv.durationMinutes,
    outcome: iv.outcome,
    notes: iv.notes,
    takeaways: iv.takeaways,
  }]);
  const interviewId = interviewIds.get(iv.importKey);
  if (!interviewId) throw new Error("L'entretien n'a pas pu être créé.");

  const exerciseIds = await ensure(sb, "interview_exercise", plan.exercises.map((e) => ({
    user_id: userId,
    interview_id: interviewId,
    import_key: e.importKey,
    position: e.position,
    title: e.title,
    difficulty: e.difficulty,
    format: e.format,
    summary: e.summary,
    statement: e.statement,
    rules: e.rules,
    pitfalls: e.pitfalls,
    to_practice: e.toPractice,
    signature: e.signature,
    starter_code: e.starterCode,
    oral_prompt: e.oralPrompt,
  })));

  const answers = plan.answers.flatMap((a) => {
    const exerciseId = exerciseIds.get(a.exerciseKey);
    return exerciseId
      ? [{
        user_id: userId,
        exercise_id: exerciseId,
        import_key: a.importKey,
        label: a.label,
        // Toujours posé : un envoi groupé met à NULL la colonne absente d'une ligne.
        language: a.language ?? DEFAULT_ANSWER_LANGUAGE,
        code: a.code,
        note: a.note,
        recorded_at: a.recordedAt,
      }]
      : [];
  });
  const answerIds = await ensure(sb, "interview_answer", answers);

  const resourceIds = await ensure(sb, "interview_resource", plan.resources.map((r) => ({
    user_id: userId,
    interview_id: interviewId,
    import_key: r.importKey,
    title: r.title,
    url: r.url,
    note: r.note,
    position: r.position,
  })));

  // Captures : celles déjà enregistrées gardent leur chemin ; il manque peut-être l'image.
  const captures = { uploaded: 0, already: 0, skipped: 0 };
  const keys = plan.files.map((f) => f.importKey);
  const known = new Map<string, string>();
  if (keys.length) {
    const { data, error } = await sb.from("interview_file").select("import_key,storage_path").in("import_key", keys);
    if (error) fail("interview_file", error);
    for (const r of (data ?? []) as Row[]) known.set(String(r.import_key), String(r.storage_path));
  }
  for (const f of plan.files) {
    const bytes = await folder.read(f.path);
    if (!bytes) {
      warnings.push(`Capture ${f.path} : fichier introuvable dans le dossier, écartée.`);
      captures.skipped++;
      continue;
    }
    const problem = captureProblem({ name: f.path, size: bytes.length, type: f.mime }, bytes.slice(0, 12));
    if (problem) {
      warnings.push(`Capture ${problem}`);
      captures.skipped++;
      continue;
    }
    const digest = await sha256(bytes);
    if (f.sha256 && f.sha256 !== digest) warnings.push(`Capture ${f.path} : empreinte différente de celle de la base (envoyée quand même).`);
    const existing = known.get(f.importKey);
    if (existing) {
      const res = await bucket.upload(existing, bytes, f.mime);
      if (res === "failed") {
        warnings.push(`Capture ${f.path} : l'image n'a pas pu être déposée.`);
        captures.skipped++;
      } else captures[res === "ok" ? "uploaded" : "already"]++;
      continue;
    }
    const exerciseId = f.exerciseKey ? exerciseIds.get(f.exerciseKey) ?? null : null;
    const id = crypto.randomUUID();
    const path = capturePath(userId, interviewId, id, f.mime);
    const { error } = await sb.from("interview_file").insert({
      id,
      user_id: userId,
      interview_id: interviewId,
      exercise_id: exerciseId,
      storage_path: path,
      mime: f.mime,
      bytes: bytes.length,
      sha256: digest,
      caption: f.caption,
      captured_at: f.capturedAt,
      position: f.position,
      import_key: f.importKey,
    });
    if (error) {
      warnings.push(`Capture ${f.path} : ${error.message}`);
      captures.skipped++;
      continue;
    }
    if ((await bucket.upload(path, bytes, f.mime)) === "failed") {
      await sb.from("interview_file").delete().eq("id", id);
      warnings.push(`Capture ${f.path} : l'image n'a pas pu être déposée, capture retirée.`);
      captures.skipped++;
      continue;
    }
    captures.uploaded++;
  }

  let process: ImportReport["process"] = "skipped";
  if (opts.markProcess && iv.outcome === "pending") {
    const { data, error } = await sb.rpc("company_process_list");
    if (error) {
      warnings.push(`« En process » non noté : ${error.message}`);
    } else if (processOf(iv.company, parseCompanyProcesses(data))) {
      process = "already";
    } else {
      const { error: setError } = await sb.rpc("company_process_set", { p_company: iv.company, p_since: iv.heldOn, p_note: null });
      if (setError) warnings.push(`« En process » non noté : ${setError.message}`);
      else process = "added";
    }
  }

  return {
    interviewId,
    exercises: exerciseIds.size,
    answers: answerIds.size,
    resources: resourceIds.size,
    captures,
    process,
    warnings,
  };
}
