"use server";

/**
 * Entretiens — actions serveur, sous la session du compte (RLS, migration 142). Tout ce qui
 * arrive du navigateur est relu (`input.ts`) ; les échecs sont RENDUS, jamais levés (en
 * production Next masque le message d'une erreur levée). Sans Supabase : la démonstration
 * en mémoire (`demo.ts`).
 *
 * Rien ici n'appelle un modèle d'IA (une Réponse de référence se DEMANDE, le worker l'écrit), ne
 * journalise un contenu, ni ne lit les lignes d'un autre compte : il reste à la personne.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { accountId, serverSupabase } from "../server-supabase";
import * as db from "./db";
import * as demo from "./demo";
import {
  code,
  parseAnswerInput,
  parseAttemptInput,
  parseExerciseInput,
  parseInterviewInput,
  parseResourceInput,
  prose,
  type Parsed,
} from "./input";
import {
  CAPTURE_MAX_BYTES,
  CAPTURE_MIMES,
  isOutcome,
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

import { NOTHING_SPOKEN, type Reference, type Spoken } from "./transcript";

/** Le résultat d'une action : sa valeur, ou ce qui a échoué (et, pour un formulaire, champ par champ). */
export type Result<T> = { ok: true; value: T } | { ok: false; error: string; errors?: Record<string, string> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isId = (v: unknown): v is string => typeof v === "string" && UUID.test(v);
const INVALID = "Cette fiche n'existe plus. Recharge la page.";

async function settle<T>(op: () => Promise<T>): Promise<Result<T>> {
  try {
    return { ok: true, value: await op() };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

function invalid<T>(parsed: Extract<Parsed<unknown>, { ok: false }>): Result<T> {
  const errors = Object.fromEntries(Object.entries(parsed.errors).filter((e): e is [string, string] => typeof e[1] === "string"));
  return { ok: false, error: Object.values(errors)[0] ?? "Vérifie les champs.", errors };
}

/** Le rang d'un élément dans sa liste (borné comme en base). */
const positionOf = (n: number): number => (Number.isInteger(n) && n >= 0 && n <= 999 ? n : 0);

/** Supprimer une ligne du compte : en base sous sa session, ou dans la démonstration. */
async function removal(
  id: string,
  remove: (sb: SupabaseClient, id: string) => Promise<void>,
  demoRemove: (id: string) => void,
): Promise<Result<null>> {
  if (!isId(id)) return { ok: false, error: INVALID };
  const sb = await serverSupabase();
  if (!sb) {
    demoRemove(id);
    return { ok: true, value: null };
  }
  return settle(async () => {
    await remove(sb, id);
    return null;
  });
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

/** La Transcription et les Réponses de référence : lues à part, par la page d'un entretien seulement. */
export async function fetchSpoken(interviewId: string): Promise<Spoken> {
  if (!isId(interviewId)) return NOTHING_SPOKEN;
  const sb = await serverSupabase();
  if (!sb) return demo.demoSpoken(interviewId);
  try {
    return await db.readSpoken(sb, interviewId);
  } catch {
    return { ...NOTHING_SPOKEN, failed: true };
  }
}

/** Les Réponses de référence seules : relues tant que l'une d'elles s'écrit. */
export async function fetchReferencesAction(interviewId: string): Promise<Result<Reference[]>> {
  if (!isId(interviewId)) return { ok: false, error: INVALID };
  const sb = await serverSupabase();
  if (!sb) return { ok: true, value: demo.demoSpoken(interviewId).references };
  return settle(() => db.readReferences(sb, interviewId));
}

/** URL signées courtes des captures d'un entretien (5 minutes). */
export async function captureUrlsAction(interviewId: string): Promise<Result<Record<string, string>>> {
  if (!isId(interviewId)) return { ok: false, error: INVALID };
  const sb = await serverSupabase();
  if (!sb) return { ok: true, value: {} };
  return settle(async () => {
    const record = await db.readInterview(sb, interviewId);
    if (!record.available || !record.value) return {};
    return db.signCaptures(sb, record.value.captures.map((c) => c.path));
  });
}

export async function fetchAttempts(exerciseId: string): Promise<Result<Attempt[]>> {
  if (!isId(exerciseId)) return { ok: false, error: INVALID };
  const sb = await serverSupabase();
  if (!sb) return { ok: true, value: demo.demoAttempts(exerciseId) };
  return settle(() => db.readAttempts(sb, exerciseId));
}

/* -------------------------------- Entretiens -------------------------------- */

export async function createInterviewAction(input: unknown, applicationId: string | null): Promise<Result<Interview>> {
  const parsed = parseInterviewInput(input);
  if (!parsed.ok) return invalid(parsed);
  const link = isId(applicationId) ? applicationId : null;
  const sb = await serverSupabase();
  if (!sb) return { ok: true, value: demo.demoAddInterview(parsed.value, link) };
  return settle(() => db.insertInterview(sb, parsed.value, link));
}

export async function updateInterviewAction(id: string, input: unknown, applicationId: string | null): Promise<Result<Interview>> {
  if (!isId(id)) return { ok: false, error: INVALID };
  const parsed = parseInterviewInput(input);
  if (!parsed.ok) return invalid(parsed);
  const link = isId(applicationId) ? applicationId : null;
  const sb = await serverSupabase();
  if (!sb) {
    const updated = demo.demoUpdateInterview(id, { ...parsed.value, applicationId: link });
    return updated ? { ok: true, value: updated } : { ok: false, error: INVALID };
  }
  return settle(() => db.updateInterview(sb, id, { ...parsed.value, applicationId: link }));
}

/** Résultat, notes, ce que j'en retiens : un champ à la fois, depuis la fiche. */
export async function patchInterviewAction(
  id: string,
  patch: { outcome?: unknown; notes?: unknown; takeaways?: unknown },
): Promise<Result<Interview>> {
  if (!isId(id)) return { ok: false, error: INVALID };
  const clean: Partial<Interview> = {};
  if (isOutcome(patch.outcome)) clean.outcome = patch.outcome;
  if (patch.notes !== undefined) clean.notes = prose(patch.notes, 20000);
  if (patch.takeaways !== undefined) clean.takeaways = prose(patch.takeaways, 20000);
  const sb = await serverSupabase();
  if (!sb) {
    const updated = demo.demoUpdateInterview(id, clean);
    return updated ? { ok: true, value: updated } : { ok: false, error: INVALID };
  }
  return settle(() => db.updateInterview(sb, id, clean));
}

export async function deleteInterviewAction(id: string): Promise<Result<null>> {
  return removal(id, db.deleteInterview, demo.demoDeleteInterview);
}

/* --------------------------------- Exercices --------------------------------- */

export async function addExerciseAction(interviewId: string, input: unknown, position: number): Promise<Result<Exercise>> {
  if (!isId(interviewId)) return { ok: false, error: INVALID };
  const parsed = parseExerciseInput(input);
  if (!parsed.ok) return invalid(parsed);
  const at = positionOf(position);
  const sb = await serverSupabase();
  if (!sb) return { ok: true, value: demo.demoAddExercise(interviewId, parsed.value, at) };
  return settle(() => db.insertExercise(sb, interviewId, parsed.value, at));
}

export async function updateExerciseAction(id: string, input: unknown): Promise<Result<Exercise>> {
  if (!isId(id)) return { ok: false, error: INVALID };
  const parsed = parseExerciseInput(input);
  if (!parsed.ok) return invalid(parsed);
  const sb = await serverSupabase();
  if (!sb) {
    const updated = demo.demoUpdateExercise(id, parsed.value);
    return updated ? { ok: true, value: updated } : { ok: false, error: INVALID };
  }
  return settle(() => db.updateExercise(sb, id, parsed.value));
}

/** « Mes tests » d'un exercice (mode S'entraîner). */
export async function patchExerciseAction(id: string, patch: { tests?: unknown }): Promise<Result<Exercise>> {
  if (!isId(id)) return { ok: false, error: INVALID };
  const clean = { tests: code(patch.tests, 50000) };
  const sb = await serverSupabase();
  if (!sb) {
    const updated = demo.demoUpdateExercise(id, clean);
    return updated ? { ok: true, value: updated } : { ok: false, error: INVALID };
  }
  return settle(() => db.updateExercise(sb, id, clean));
}

export async function deleteExerciseAction(id: string): Promise<Result<null>> {
  return removal(id, db.deleteExercise, demo.demoDeleteExercise);
}

/** Demander (ou refaire) la Réponse de référence d'un exercice. Rien n'est écrit ici : le worker s'en charge. */
export async function requestReferenceAction(exerciseId: string, again: boolean): Promise<Result<null>> {
  if (!isId(exerciseId)) return { ok: false, error: INVALID };
  const sb = await serverSupabase();
  if (!sb) {
    demo.demoRequestReference(exerciseId);
    return { ok: true, value: null };
  }
  return settle(async () => {
    await db.requestReference(sb, exerciseId, again === true);
    return null;
  });
}

export async function deleteTranscriptAction(id: string): Promise<Result<null>> {
  return removal(id, db.deleteTranscript, demo.demoDeleteTranscript);
}

/* ------------------------- Réponses, ressources, captures ------------------------- */

export async function addAnswerAction(exerciseId: string, input: unknown, oral = false): Promise<Result<Answer>> {
  if (!isId(exerciseId)) return { ok: false, error: INVALID };
  const parsed = parseAnswerInput(input);
  if (!parsed.ok) return invalid(parsed);
  const sb = await serverSupabase();
  if (!sb) return { ok: true, value: demo.demoAddAnswer(exerciseId, parsed.value, oral === true) };
  return settle(() => db.insertAnswer(sb, exerciseId, parsed.value, oral === true));
}

export async function deleteAnswerAction(id: string): Promise<Result<null>> {
  return removal(id, db.deleteAnswer, demo.demoDeleteAnswer);
}

export async function addResourceAction(interviewId: string, input: unknown, position: number): Promise<Result<Resource>> {
  if (!isId(interviewId)) return { ok: false, error: INVALID };
  const parsed = parseResourceInput(input);
  if (!parsed.ok) return invalid(parsed);
  const at = positionOf(position);
  const sb = await serverSupabase();
  if (!sb) return { ok: true, value: demo.demoAddResource(interviewId, parsed.value, at) };
  return settle(() => db.insertResource(sb, interviewId, parsed.value, at));
}

export async function deleteResourceAction(id: string): Promise<Result<null>> {
  return removal(id, db.deleteResource, demo.demoDeleteResource);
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
}): Promise<Result<Capture>> {
  if (!isId(input.interviewId) || (input.exerciseId !== null && !isId(input.exerciseId))) return { ok: false, error: INVALID };
  if (!(CAPTURE_MIMES as readonly string[]).includes(input.mime)) return { ok: false, error: "Une capture est une image JPG, PNG ou WebP." };
  if (!Number.isInteger(input.bytes) || input.bytes < 1 || input.bytes > CAPTURE_MAX_BYTES) {
    return { ok: false, error: "Une capture fait 5 Mo au plus." };
  }
  const sb = await serverSupabase();
  if (!sb) return { ok: false, error: "Les captures demandent un compte connecté." };
  return settle(async () => {
    const userId = await accountId(sb);
    if (!userId) throw new Error("Connecte-toi à Kairo pour déposer une capture.");
    return db.insertCapture(sb, userId, {
      interviewId: input.interviewId,
      exerciseId: input.exerciseId,
      mime: input.mime as CaptureMime,
      bytes: input.bytes,
      caption: typeof input.caption === "string" && input.caption.trim() ? input.caption.trim().slice(0, 200) : null,
      position: positionOf(input.position),
    });
  });
}

export async function deleteCaptureAction(id: string): Promise<Result<null>> {
  return removal(id, db.deleteCapture, () => {});
}

/* ---------------------------------- Essais ---------------------------------- */

export async function saveAttemptAction(exerciseId: string, input: unknown): Promise<Result<Attempt>> {
  if (!isId(exerciseId)) return { ok: false, error: INVALID };
  const parsed = parseAttemptInput(input);
  if (!parsed.ok) return invalid(parsed);
  const sb = await serverSupabase();
  if (!sb) return { ok: true, value: demo.demoAddAttempt(exerciseId, parsed.value) };
  return settle(() => db.insertAttempt(sb, exerciseId, parsed.value));
}

export async function deleteAttemptAction(id: string): Promise<Result<null>> {
  return removal(id, db.deleteAttempt, demo.demoDeleteAttempt);
}
