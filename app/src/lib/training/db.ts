/**
 * Entraînement — lectures et écritures de l'app sous la session du compte (RLS + paywall de la
 * 221). Un passage s'écrit avec la mémoire calculée ici (`nextPassage`, le même moteur que le
 * MCP) ; la base refuse un passage daté d'avant le dernier ou de demain. Rien n'appelle un modèle.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { OPPORTUNITY_VIEW } from "../data";
import { SUBSCRIPTION_REQUIRED } from "../paywall";
import type { Grade } from "./fsrs";
import { companyMatchKey, lastPassages, nextPassage, type ReviewRow } from "./items";
import type { Space } from "./plan";
import { toReviewRow, TRAINING_REVIEW_COLS } from "./rows";

export const TRAINING_UNAVAILABLE = "L'entraînement n'est pas encore disponible. Réessaie plus tard.";

/** Les candidatures en cours : leurs firmes sont « visées » (comme `prochaine_question`). */
const OPEN_STATUSES = ["applied", "followed_up", "replied", "interview", "offer"];

function trainingFailure(error: { code?: string; message: string }): Error {
  if (error.code === "PGRST205" || error.code === "42P01") return new Error(TRAINING_UNAVAILABLE);
  if (error.code === "42501") return new Error(SUBSCRIPTION_REQUIRED);
  if (/training_review_cap/.test(error.message)) return new Error("Trop de passages gardés : la limite du compte est atteinte.");
  if (/training_review_(order|future)/.test(error.message)) {
    return new Error("Un passage plus récent existe déjà pour cette question (un autre appareil ?). Recharge la page.");
  }
  if (/training_review_exercise_fkey/.test(error.message)) return new Error("Cette question n'existe plus. Recharge la page.");
  console.warn("[kairo/training] écriture refusée :", error.code ?? "sans code");
  return new Error("L'enregistrement n'a pas abouti. Réessaie.");
}

/** Les firmes visées : entretiens à venir et candidatures en cours (clés normalisées). */
export async function readTargets(sb: SupabaseClient, today: string): Promise<string[]> {
  // Indépendantes : ensemble (chantier perf-donnees, 27/11). Les offres des candidatures suivent.
  const [upcoming, apps] = await Promise.all([
    sb.from("interview").select("company").gte("held_on", today).limit(200),
    sb.from("application").select("opportunity_id").in("status", OPEN_STATUSES).limit(300),
  ]);
  const out = new Set(((upcoming.data ?? []) as { company: string | null }[]).map((i) => companyMatchKey(i.company ?? "")));
  const ids = ((apps.data ?? []) as { opportunity_id: string | null }[]).map((a) => a.opportunity_id).filter((x): x is string => Boolean(x));
  if (ids.length) {
    const offers = await sb.from(OPPORTUNITY_VIEW).select("id,company").in("id", ids);
    for (const o of (offers.data ?? []) as { company: string | null }[]) if (o.company) out.add(companyMatchKey(o.company));
  }
  return [...out].filter(Boolean);
}

export interface Graded {
  id: string;
  grade: Grade;
  reviewedOn: string;
  dueOn: string;
  intervalDays: number;
  count: number;
}

/** Les passages d'UNE question (id d'exercice, ou clé d'une question vue en vrai). */
async function passagesOf(sb: SupabaseClient, key: { exerciseId: string } | { realKey: string }): Promise<ReviewRow[]> {
  const q = sb.from("training_review").select(TRAINING_REVIEW_COLS);
  const { data, error } = await ("exerciseId" in key ? q.eq("exercise_id", key.exerciseId) : q.eq("real_key", key.realKey)).limit(1000);
  if (error) throw trainingFailure(error);
  return ((data ?? []) as Record<string, unknown>[]).map(toReviewRow);
}

/** Noter une question : un passage de plus, daté du jour du moteur, origine « app ». */
export async function gradeQuestion(
  sb: SupabaseClient,
  key: { exerciseId: string } | { realKey: string },
  grade: Grade,
  today: string,
  feedback: string | null,
): Promise<Graded> {
  const rows = await passagesOf(sb, key);
  const last = lastPassages(rows).get("exerciseId" in key ? key.exerciseId : key.realKey) ?? null;
  const passage = nextPassage(last, grade, today);
  const target = "exerciseId" in key ? { exercise_id: key.exerciseId } : { real_key: key.realKey };
  const { data, error } = await sb
    .from("training_review")
    .insert({ ...target, ...passage, feedback, origin: "app" })
    .select("id")
    .single();
  if (error) throw trainingFailure(error);
  return {
    id: String((data as { id: string }).id),
    grade,
    reviewedOn: passage.reviewed_on,
    dueOn: passage.due_on,
    intervalDays: passage.interval_days,
    count: rows.length + 1,
  };
}

/** Annuler une note : le passage s'efface (la question reprend son état d'avant). */
export async function undoPassage(sb: SupabaseClient, id: string): Promise<void> {
  const { error } = await sb.from("training_review").delete().eq("id", id);
  if (error) throw trainingFailure(error);
}

/**
 * Changer l'espace d'une de mes questions : posé par la personne, il ne bouge plus. `null` : la
 * règle reprend la main (le déclencheur de la 221 recalcule l'espace).
 */
export async function moveSpace(sb: SupabaseClient, exerciseId: string, space: Space | null): Promise<Space> {
  const patch = space ? { space, space_by: "person" } : { space_by: "rule" };
  const { data, error } = await sb.from("interview_exercise").update(patch).eq("id", exerciseId).select("space").single();
  if (error) {
    if (error.code === "42703") throw new Error(TRAINING_UNAVAILABLE);
    throw trainingFailure(error);
  }
  return (data as { space: Space }).space;
}
