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
import { isReviewStatus, type QuestionAnswer, type Review, type ReviewStatus, type TagState } from "./model";
import { tagFromName } from "./tags";

export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isId = (v: unknown): v is string => typeof v === "string" && UUID.test(v);
const INVALID = "Cette question n'existe plus. Recharge la page.";
const NO_SESSION = "Ta session a expiré : reconnecte-toi.";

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
  const ids = Array.isArray(exerciseIds) ? exerciseIds.filter(isId).slice(0, 200) : [];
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
    if (!userId) throw new Error(NO_SESSION);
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
  state: TagState,
): Promise<Result<{ key: string; label: string | null }>> {
  if (!isId(exerciseId) || !["added", "removed", "none"].includes(state)) return { ok: false, error: INVALID };
  const tag = tagFromName(typeof name === "string" ? name : "");
  if (!tag) return { ok: false, error: "Une compétence se nomme avec des lettres ou des chiffres (40 caractères au plus)." };
  const { key, label } = tag;
  const sb = await serverSupabase();
  if (!sb) {
    demo.demoSetTag(exerciseId, key, label, state);
    return { ok: true, value: { key, label } };
  }
  return settle(async () => {
    const userId = await accountId(sb);
    if (!userId) throw new Error(NO_SESSION);
    await db.setTag(sb, userId, exerciseId, key, label, state);
    return { key, label };
  });
}
