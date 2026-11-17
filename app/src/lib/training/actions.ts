"use server";

/**
 * Entraînement — actions serveur, sous la session du compte. Les échecs sont RENDUS, jamais
 * levés. Sans Supabase (démonstration) : rien ne se garde, la séance avance quand même.
 */
import { prose } from "../interviews/input";
import { demoGrade, demoUndo } from "../questions/demo";
import { serverSupabase } from "../server-supabase";
import * as db from "./db";
import { trainingDay } from "./items";
import { isGrade, isSpace, type Space } from "./plan";
import { REAL_QUESTIONS } from "./real-questions";

export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REAL_KEYS = new Set(REAL_QUESTIONS.map((q) => q.key));
const INVALID = "Cette question n'existe plus. Recharge la page.";

async function settle<T>(op: () => Promise<T>): Promise<Result<T>> {
  try {
    return { ok: true, value: await op() };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/** Les firmes visées (entretiens à venir, candidatures en cours) : leurs questions vues en vrai passent d'abord. */
export async function fetchTargets(today: string): Promise<string[]> {
  const sb = await serverSupabase();
  if (!sb) return [];
  try {
    return await db.readTargets(sb, today);
  } catch {
    return [];
  }
}

/** Noter une question de 1 (raté) à 4 (facile) : elle revient au jour que calcule le moteur. */
export async function gradeAction(key: string, grade: number, feedback?: string): Promise<Result<db.Graded>> {
  const target = typeof key === "string" && UUID.test(key) ? { exerciseId: key.toLowerCase() } : REAL_KEYS.has(key) ? { realKey: key } : null;
  if (!target || !isGrade(grade)) return { ok: false, error: INVALID };
  const note = prose(typeof feedback === "string" ? feedback : "", 2000);
  const today = trainingDay();
  const sb = await serverSupabase();
  if (!sb) return { ok: true, value: demoGrade(target, grade, note) };
  return settle(() => db.gradeQuestion(sb, target, grade, today, note));
}

export async function undoGradeAction(id: string): Promise<Result<null>> {
  if (typeof id !== "string" || !UUID.test(id)) return { ok: false, error: INVALID };
  const sb = await serverSupabase();
  if (!sb) {
    demoUndo(id);
    return { ok: true, value: null };
  }
  return settle(async () => {
    await db.undoPassage(sb, id);
    return null;
  });
}

/** Ranger une de mes questions dans un autre espace (null : l'espace proposé par la règle). */
export async function moveSpaceAction(exerciseId: string, space: Space | null): Promise<Result<Space>> {
  if (typeof exerciseId !== "string" || !UUID.test(exerciseId) || (space !== null && !isSpace(space))) return { ok: false, error: INVALID };
  const sb = await serverSupabase();
  if (!sb) return { ok: true, value: space ?? "technique" };
  return settle(() => db.moveSpace(sb, exerciseId, space));
}
