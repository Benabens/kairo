/**
 * « En process » par entreprise en base (`company_process`, migration 126) : lu avec le
 * chargement du shell et par le serveur du copilote, écrit depuis la fiche. Le client est
 * injecté (cookies du compte, ou jeton de l'extension) : la RLS ne rend que ses lignes.
 *
 * Sans la 126 : aucune entreprise en process (rien n'est montré, rien n'est refusé), et une
 * écriture répond « indisponible » — jamais une panne de l'écran.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { parseCompanyProcesses, type CompanyProcess } from "./company-process";

function isMissing(error: { code?: string }): boolean {
  // Table ou fonction absente (PostgREST, Postgres).
  return error.code === "PGRST202" || error.code === "PGRST205" || error.code === "42P01" || error.code === "42883";
}

export const PROCESS_UNAVAILABLE = "Le suivi « en process » n'est pas encore disponible. Réessaie plus tard.";

/** Jamais bloquant : une lecture qui échoue rend une liste vide. */
export async function readCompanyProcesses(sb: SupabaseClient): Promise<CompanyProcess[]> {
  try {
    const { data, error } = await sb.rpc("company_process_list");
    if (error) {
      if (!isMissing(error)) console.warn("[kairo/process] entreprises en process illisibles :", error.message);
      return [];
    }
    return parseCompanyProcesses(data);
  } catch (err) {
    console.warn("[kairo/process] entreprises en process illisibles :", err instanceof Error ? err.message : err);
    return [];
  }
}

/** Pose (ou met à jour) l'entreprise ; la même écrite autrement est la même ligne (la base le tient). */
export async function writeCompanyProcess(sb: SupabaseClient, input: { company: string; since: string | null; note: string | null }): Promise<void> {
  const { error } = await sb.rpc("company_process_set", { p_company: input.company, p_since: input.since, p_note: input.note });
  if (error) throw new Error(isMissing(error) ? PROCESS_UNAVAILABLE : error.message);
}

export async function deleteCompanyProcess(sb: SupabaseClient, id: string): Promise<void> {
  const { error } = await sb.from("company_process").delete().eq("id", id);
  if (error) throw new Error(isMissing(error) ? PROCESS_UNAVAILABLE : error.message);
}
