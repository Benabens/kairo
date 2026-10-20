/**
 * Bilan des Échéances — ce que ses routes serveur partagent : la file (`llm_job`, kind
 * `agenda_extract`, migration 161). Aucune IA n'est appelée ici (règle du dépôt) : le bilan part
 * en file, le worker du compte le lit, l'écran suit sa lecture puis ferme le job (bilan et
 * lecture effacés de la ligne).
 */
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

const REASONS = ["quota", "cap", "closed", "expired", "error"] as const;
export type BilanFailure = (typeof REASONS)[number];

export type BilanJobView =
  | { status: "waiting" }
  | { status: "done"; reading: unknown }
  | { status: "failed"; reason: BilanFailure; retryAt: string | null };

export class BilanQueueError extends Error {
  constructor(
    readonly code: "busy" | "invalid" | "unavailable" | "error",
    message: string,
  ) {
    super(message);
  }
}

/** Le bilan part en file pour le worker du compte ; rend l'identifiant du job. */
export async function enqueueBilan(sb: SupabaseClient, text: string): Promise<string> {
  const { data, error } = await sb.rpc("agenda_job_enqueue", { p_text: text });
  if (error) {
    if (error.code === "54000") throw new BilanQueueError("busy", error.message);
    if (error.code === "22023") throw new BilanQueueError("invalid", error.message);
    if (error.code === "PGRST202" || error.code === "42883") throw new BilanQueueError("unavailable", error.message);
    throw new BilanQueueError("error", error.message);
  }
  if (typeof data !== "string") throw new BilanQueueError("error", "file indisponible");
  return data;
}

/** Où en est le job du compte (RLS : jamais celui d'un autre). */
export async function readBilanJob(sb: SupabaseClient, id: string): Promise<BilanJobView> {
  const { data, error } = await sb.from("llm_job").select("status, result").eq("id", id).eq("kind", "agenda_extract").maybeSingle();
  if (error) throw new Error(error.message);
  const row = data as { status: string; result: Record<string, unknown> | null } | null;
  if (!row) return { status: "failed", reason: "expired", retryAt: null };
  if (row.status === "done" && row.result && "reading" in row.result) return { status: "done", reading: row.result.reading };
  if (row.status === "failed" || row.status === "done") {
    const raw = row.result?.reason;
    const reason: BilanFailure = typeof raw === "string" && (REASONS as readonly string[]).includes(raw) ? (raw as BilanFailure) : "error";
    const retryAt = typeof row.result?.retry_at === "string" ? row.result.retry_at : null;
    return { status: "failed", reason, retryAt };
  }
  return { status: "waiting" };
}

/** L'écran n'attend plus ce job : annulé s'il était en file, bilan et lecture effacés de sa ligne. */
export async function closeBilanJob(sb: SupabaseClient, id: string): Promise<void> {
  const { error } = await sb.rpc("agenda_job_close", { p_id: id });
  if (error) throw new Error(error.message);
}
