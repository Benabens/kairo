"use server";

/**
 * Entretiens — actions serveur, sous la session du compte (RLS, migration 132). Tout ce qui
 * arrive du navigateur est relu (`input.ts`) ; les échecs sont RENDUS, jamais levés (en
 * production Next masque le message d'une erreur levée). Sans Supabase : la démonstration
 * en mémoire (`demo.ts`).
 *
 * Rien ici n'appelle un modèle d'IA, ne journalise un contenu, ni ne lit les lignes d'un
 * autre compte : le contenu d'un entretien reste à la personne.
 */
import { accountId, serverSupabase } from "../server-supabase";
import * as db from "./db";
import * as demo from "./demo";
import {
  parseAnswerInput,
  parseAttemptInput,
  parseExerciseInput,
  parseInterviewInput,
  parseResourceInput,
  type Parsed,
} from "./input";
import {
  CAPTURE_MAX_BYTES,
  CAPTURE_MIMES,
  type Answer,
  type Attempt,
  type Capture,
  type CaptureMime,
  type Exercise,
  type Interview,
  type InterviewRecord,
  type InterviewSummary,
  type Resource,
} from "./model";

export type Done<T> = { ok: true; value: T } | { ok: false; error: string; errors?: Record<string, string> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isId = (v: unknown): v is string => typeof v === "string" && UUID.test(v);
const INVALID = "Cette fiche n'existe plus. Recharge la page.";

async function attempt<T>(op: () => Promise<T>): Promise<Done<T>> {
  try {
    return { ok: true, value: await op() };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

function invalid<T>(parsed: Extract<Parsed<unknown>, { ok: false }>): Done<T> {
  const errors = Object.fromEntries(Object.entries(parsed.errors).filter((e): e is [string, string] => typeof e[1] === "string"));
  return { ok: false, error: Object.values(errors)[0] ?? "Vérifie les champs.", errors };
}

/* --------------------------------- Lectures --------------------------------- */

export async function fetchInterviews(): Promise<db.Read<InterviewSummary[]>> {
  const sb = await serverSupabase();
  if (!sb) return { available: true, value: demo.demoInterviews() };
  try {
    return await db.readInterviews(sb);
  } catch {
    return { available: false };
  }
}

export async function fetchInterview(id: string): Promise<db.Read<InterviewRecord | null>> {
  if (!isId(id)) return { available: true, value: null };
  const sb = await serverSupabase();
  if (!sb) return { available: true, value: demo.demoInterview(id) };
  try {
    return await db.readInterview(sb, id);
  } catch {
    return { available: false };
  }
}

/** URL signées courtes des captures d'un entretien (5 minutes). */
export async function captureUrlsAction(interviewId: string): Promise<Done<Record<string, string>>> {
  if (!isId(interviewId)) return { ok: false, error: INVALID };
  const sb = await serverSupabase();
  if (!sb) return { ok: true, value: {} };
  return attempt(async () => {
    const record = await db.readInterview(sb, interviewId);
    if (!record.available || !record.value) return {};
    return db.signCaptures(sb, record.value.captures.map((c) => c.path));
  });
}

export async function fetchAttempts(exerciseId: string): Promise<Done<Attempt[]>> {
  if (!isId(exerciseId)) return { ok: false, error: INVALID };
  const sb = await serverSupabase();
  if (!sb) return { ok: true, value: demo.demoAttempts(exerciseId) };
  return attempt(() => db.readAttempts(sb, exerciseId));
}

/* -------------------------------- Entretiens -------------------------------- */

export async function createInterviewAction(input: unknown, applicationId: string | null): Promise<Done<Interview>> {
  const parsed = parseInterviewInput(input);
  if (!parsed.ok) return invalid(parsed);
  const link = isId(applicationId) ? applicationId : null;
  const sb = await serverSupabase();
  if (!sb) return { ok: true, value: demo.demoAddInterview(parsed.value, link) };
  return attempt(() => db.insertInterview(sb, parsed.value, link));
}

export async function updateInterviewAction(id: string, input: unknown, applicationId: string | null): Promise<Done<Interview>> {
  if (!isId(id)) return { ok: false, error: INVALID };
  const parsed = parseInterviewInput(input);
  if (!parsed.ok) return invalid(parsed);
  const link = isId(applicationId) ? applicationId : null;
  const sb = await serverSupabase();
  if (!sb) {
    const updated = demo.demoUpdateInterview(id, { ...parsed.value, applicationId: link });
    return updated ? { ok: true, value: updated } : { ok: false, error: INVALID };
  }
  return attempt(() => db.updateInterview(sb, id, { ...parsed.value, applicationId: link }));
}

/** Résultat, notes, ce que j'en retiens : un champ à la fois, depuis la fiche. */
export async function patchInterviewAction(
  id: string,
  patch: { outcome?: unknown; notes?: unknown; takeaways?: unknown },
): Promise<Done<Interview>> {
  if (!isId(id)) return { ok: false, error: INVALID };
  const clean: Partial<Interview> = {};
  if (patch.outcome !== undefined) {
    const parsed = parseInterviewInput({ company: "x", heldOn: "2000-01-01", outcome: patch.outcome });
    if (parsed.ok) clean.outcome = parsed.value.outcome;
  }
  const prose = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 20000) : null);
  if (patch.notes !== undefined) clean.notes = prose(patch.notes);
  if (patch.takeaways !== undefined) clean.takeaways = prose(patch.takeaways);
  const sb = await serverSupabase();
  if (!sb) {
    const updated = demo.demoUpdateInterview(id, clean);
    return updated ? { ok: true, value: updated } : { ok: false, error: INVALID };
  }
  return attempt(() => db.updateInterview(sb, id, clean));
}

export async function deleteInterviewAction(id: string): Promise<Done<null>> {
  if (!isId(id)) return { ok: false, error: INVALID };
  const sb = await serverSupabase();
  if (!sb) {
    demo.demoDeleteInterview(id);
    return { ok: true, value: null };
  }
  return attempt(async () => {
    await db.deleteInterview(sb, id);
    return null;
  });
}

/* --------------------------------- Exercices --------------------------------- */

export async function addExerciseAction(interviewId: string, input: unknown, position: number): Promise<Done<Exercise>> {
  if (!isId(interviewId)) return { ok: false, error: INVALID };
  const parsed = parseExerciseInput(input);
  if (!parsed.ok) return invalid(parsed);
  const at = Number.isInteger(position) && position >= 0 && position <= 999 ? position : 0;
  const sb = await serverSupabase();
  if (!sb) return { ok: true, value: demo.demoAddExercise(interviewId, parsed.value, at) };
  return attempt(() => db.insertExercise(sb, interviewId, parsed.value, at));
}

export async function updateExerciseAction(id: string, input: unknown): Promise<Done<Exercise>> {
  if (!isId(id)) return { ok: false, error: INVALID };
  const parsed = parseExerciseInput(input);
  if (!parsed.ok) return invalid(parsed);
  const sb = await serverSupabase();
  if (!sb) {
    const updated = demo.demoUpdateExercise(id, parsed.value);
    return updated ? { ok: true, value: updated } : { ok: false, error: INVALID };
  }
  return attempt(() => db.updateExercise(sb, id, parsed.value));
}

/** « Mes tests » ou « Ce que j'en retiens » d'un exercice. */
export async function patchExerciseAction(id: string, patch: { tests?: unknown; takeaways?: unknown }): Promise<Done<Exercise>> {
  if (!isId(id)) return { ok: false, error: INVALID };
  const clean: { tests?: string | null; takeaways?: string | null } = {};
  if (patch.tests !== undefined) clean.tests = typeof patch.tests === "string" && patch.tests.trim() ? patch.tests.slice(0, 50000) : null;
  if (patch.takeaways !== undefined) {
    clean.takeaways = typeof patch.takeaways === "string" && patch.takeaways.trim() ? patch.takeaways.trim().slice(0, 20000) : null;
  }
  const sb = await serverSupabase();
  if (!sb) {
    const updated = demo.demoUpdateExercise(id, clean);
    return updated ? { ok: true, value: updated } : { ok: false, error: INVALID };
  }
  return attempt(() => db.updateExercise(sb, id, clean));
}

export async function deleteExerciseAction(id: string): Promise<Done<null>> {
  if (!isId(id)) return { ok: false, error: INVALID };
  const sb = await serverSupabase();
  if (!sb) {
    demo.demoDeleteExercise(id);
    return { ok: true, value: null };
  }
  return attempt(async () => {
    await db.deleteExercise(sb, id);
    return null;
  });
}

/* ------------------------- Réponses, ressources, captures ------------------------- */

export async function addAnswerAction(exerciseId: string, input: unknown): Promise<Done<Answer>> {
  if (!isId(exerciseId)) return { ok: false, error: INVALID };
  const parsed = parseAnswerInput(input);
  if (!parsed.ok) return invalid(parsed);
  const sb = await serverSupabase();
  if (!sb) return { ok: true, value: demo.demoAddAnswer(exerciseId, parsed.value) };
  return attempt(() => db.insertAnswer(sb, exerciseId, parsed.value));
}

export async function deleteAnswerAction(id: string): Promise<Done<null>> {
  if (!isId(id)) return { ok: false, error: INVALID };
  const sb = await serverSupabase();
  if (!sb) {
    demo.demoDeleteAnswer(id);
    return { ok: true, value: null };
  }
  return attempt(async () => {
    await db.deleteAnswer(sb, id);
    return null;
  });
}

export async function addResourceAction(interviewId: string, input: unknown, position: number): Promise<Done<Resource>> {
  if (!isId(interviewId)) return { ok: false, error: INVALID };
  const parsed = parseResourceInput(input);
  if (!parsed.ok) return invalid(parsed);
  const at = Number.isInteger(position) && position >= 0 && position <= 999 ? position : 0;
  const sb = await serverSupabase();
  if (!sb) return { ok: true, value: demo.demoAddResource(interviewId, parsed.value, at) };
  return attempt(() => db.insertResource(sb, interviewId, parsed.value, at));
}

export async function deleteResourceAction(id: string): Promise<Done<null>> {
  if (!isId(id)) return { ok: false, error: INVALID };
  const sb = await serverSupabase();
  if (!sb) {
    demo.demoDeleteResource(id);
    return { ok: true, value: null };
  }
  return attempt(async () => {
    await db.deleteResource(sb, id);
    return null;
  });
}

/**
 * Prépare une capture : la ligne d'abord (la base fixe le chemin), puis le navigateur dépose
 * l'image dans le bucket privé, sous sa session — le serveur de l'app ne voit pas le fichier.
 */
export async function prepareCaptureAction(input: {
  interviewId: string;
  exerciseId: string | null;
  mime: string;
  bytes: number;
  caption: string | null;
  position: number;
}): Promise<Done<Capture>> {
  if (!isId(input.interviewId) || (input.exerciseId !== null && !isId(input.exerciseId))) return { ok: false, error: INVALID };
  if (!(CAPTURE_MIMES as readonly string[]).includes(input.mime)) return { ok: false, error: "Une capture est une image JPG, PNG ou WebP." };
  if (!Number.isInteger(input.bytes) || input.bytes < 1 || input.bytes > CAPTURE_MAX_BYTES) {
    return { ok: false, error: "Une capture fait 5 Mo au plus." };
  }
  const sb = await serverSupabase();
  if (!sb) return { ok: false, error: "Les captures demandent un compte connecté." };
  return attempt(async () => {
    const userId = await accountId(sb);
    if (!userId) throw new Error("Connecte-toi à Kairo pour déposer une capture.");
    return db.insertCapture(sb, userId, {
      interviewId: input.interviewId,
      exerciseId: input.exerciseId,
      mime: input.mime as CaptureMime,
      bytes: input.bytes,
      caption: typeof input.caption === "string" && input.caption.trim() ? input.caption.trim().slice(0, 200) : null,
      position: Number.isInteger(input.position) && input.position >= 0 && input.position <= 999 ? input.position : 0,
    });
  });
}

export async function deleteCaptureAction(id: string): Promise<Done<null>> {
  if (!isId(id)) return { ok: false, error: INVALID };
  const sb = await serverSupabase();
  if (!sb) return { ok: true, value: null };
  return attempt(async () => {
    await db.deleteCapture(sb, id);
    return null;
  });
}

/* ---------------------------------- Essais ---------------------------------- */

export async function saveAttemptAction(exerciseId: string, input: unknown): Promise<Done<Attempt>> {
  if (!isId(exerciseId)) return { ok: false, error: INVALID };
  const parsed = parseAttemptInput(input);
  if (!parsed.ok) return invalid(parsed);
  const sb = await serverSupabase();
  if (!sb) return { ok: true, value: demo.demoAddAttempt(exerciseId, parsed.value) };
  return attempt(() => db.insertAttempt(sb, exerciseId, parsed.value));
}

export async function deleteAttemptAction(id: string): Promise<Done<null>> {
  if (!isId(id)) return { ok: false, error: INVALID };
  const sb = await serverSupabase();
  if (!sb) {
    demo.demoDeleteAttempt(id);
    return { ok: true, value: null };
  }
  return attempt(async () => {
    await db.deleteAttempt(sb, id);
    return null;
  });
}
