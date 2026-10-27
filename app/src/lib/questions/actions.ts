"use server";

/**
 * Entretiens › Questions — lectures et actions serveur, sous la session du compte (RLS,
 * migrations 142 et 195). Les échecs sont RENDUS, jamais levés. Sans Supabase : la
 * démonstration en mémoire (`demo.ts`).
 *
 * Rien ici n'appelle un modèle d'IA : les compétences sont proposées par des règles écrites
 * (`tags.ts`) et posées par la personne. Aucun contenu au journal.
 */
import { accountId, serverSupabase } from "../server-supabase";
import { prose } from "../interviews/input";
import * as db from "./db";
import * as demo from "./demo";
import { isReviewStatus, type QuestionAnswer, type Review, type ReviewStatus } from "./model";
import { isTagKey, normalizeTag, vocabularyKey } from "./tags";

export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isId = (v: unknown): v is string => typeof v === "string" && UUID.test(v);
const INVALID = "Cette question n'existe plus. Recharge la page.";

async function settle<T>(op: () => Promise<T>): Promise<Result<T>> {
  try {
    return { ok: true, value: await op() };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function fetchBank(): Promise<db.BankRead> {
  const sb = await serverSupabase();
  if (!sb) return demo.demoBank();
  try {
    return await db.readBank(sb);
  } catch {
    return { available: false };
  }
}

/** Les réponses gardées de quelques questions (la fiche, une série d'entraînement). */
export async function fetchAnswers(exerciseIds: string[]): Promise<Record<string, QuestionAnswer[]>> {
  const ids = exerciseIds.filter(isId).slice(0, 200);
  const sb = await serverSupabase();
  if (!sb) return demo.demoAnswers(ids);
  try {
    return await db.readAnswers(sb, ids);
  } catch {
    return {};
  }
}

/** Marquer une question : à revoir, en cours, maîtrisée (une révision de plus, datée de maintenant). */
export async function markQuestionAction(exerciseId: string, status: ReviewStatus): Promise<Result<Pick<Review, "status" | "reviewedAt" | "reviewCount">>> {
  if (!isId(exerciseId) || !isReviewStatus(status)) return { ok: false, error: INVALID };
  const sb = await serverSupabase();
  if (!sb) return { ok: true, value: demo.demoMark(exerciseId, status) };
  return settle(() => db.markReview(sb, exerciseId, status));
}

/** La réponse modèle ou les notes d'une question (vide = effacé). */
export async function saveQuestionTextAction(exerciseId: string, field: "modelAnswer" | "notes", value: string): Promise<Result<Review>> {
  if (!isId(exerciseId) || (field !== "modelAnswer" && field !== "notes")) return { ok: false, error: INVALID };
  const text = prose(value, 20000);
  const sb = await serverSupabase();
  if (!sb) return { ok: true, value: demo.demoSaveText(exerciseId, field, text) };
  return settle(async () => {
    const userId = await accountId(sb);
    if (!userId) throw new Error(INVALID);
    return db.saveReviewText(sb, userId, exerciseId, field, text);
  });
}

/**
 * Une compétence d'une question. `name` : une clé du vocabulaire ou ce que la personne a tapé
 * (« Market making » devient la clé « market-making », son libellé est gardé). `state` : posée,
 * retirée (une proposition des règles) ou effacée.
 */
export async function setQuestionTagAction(
  exerciseId: string,
  name: string,
  state: "added" | "removed" | "none",
): Promise<Result<{ key: string; label: string | null }>> {
  if (!isId(exerciseId) || !["added", "removed", "none"].includes(state)) return { ok: false, error: INVALID };
  const typed = typeof name === "string" ? name.trim().slice(0, 40) : "";
  const known = vocabularyKey(typed);
  const key = known ?? normalizeTag(typed);
  if (!isTagKey(key)) return { ok: false, error: "Une compétence se nomme avec des lettres ou des chiffres (40 caractères au plus)." };
  // Un libellé n'est gardé que pour une compétence créée, quand il dit plus que sa clé.
  const label = known !== null || typed === key ? null : typed;
  const sb = await serverSupabase();
  if (!sb) {
    demo.demoSetTag(exerciseId, key, label, state);
    return { ok: true, value: { key, label } };
  }
  return settle(async () => {
    const userId = await accountId(sb);
    if (!userId) throw new Error(INVALID);
    await db.setTag(sb, userId, exerciseId, key, label, state);
    return { key, label };
  });
}
