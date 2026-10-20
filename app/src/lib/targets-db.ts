/**
 * Les entreprises cibles en base (migration 175) : lues avec le chargement du shell, écrites
 * depuis Réglages et l'accueil. Le client est injecté (cookies du compte) : la RLS ne rend que
 * sa liste.
 *
 * Sans la migration : liste vide, la section dit qu'elle n'est pas encore disponible, une
 * écriture répond « indisponible ». Jamais une panne de l'écran.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { parseTargets, savePayload, type CompanyTarget } from "./targets";

function isMissing(error: { code?: string }): boolean {
  // Table ou fonction absente (PostgREST, Postgres).
  return ["PGRST202", "PGRST205", "42P01", "42883"].includes(error.code ?? "");
}

export const TARGETS_UNAVAILABLE = "Les entreprises cibles ne s'enregistrent pas encore. Réessaie plus tard.";

export interface TargetsRead {
  /** false : la migration 175 n'est pas là. */
  available: boolean;
  targets: CompanyTarget[];
}

/** La liste du compte. Illisible : vide (et disponible, sauf migration absente). */
export async function readCompanyTargets(sb: SupabaseClient): Promise<TargetsRead> {
  try {
    const { data, error } = await sb.rpc("company_target_list");
    if (error) {
      if (!isMissing(error)) console.warn("[kairo/cibles] company_target_list illisible :", error.message);
      return { available: !isMissing(error), targets: [] };
    }
    return { available: true, targets: parseTargets(data) };
  } catch (err) {
    console.warn("[kairo/cibles] company_target_list illisible :", err instanceof Error ? err.message : err);
    return { available: true, targets: [] };
  }
}

/** Remplace la liste du compte (dans son ordre), puis la relit avec les noms de son Réseau. */
export async function writeCompanyTargets(sb: SupabaseClient, list: readonly CompanyTarget[]): Promise<CompanyTarget[]> {
  const { error } = await sb.rpc("company_target_set", { p_items: savePayload(list) });
  if (error) throw new Error(isMissing(error) ? TARGETS_UNAVAILABLE : error.message);
  const read = await readCompanyTargets(sb);
  return read.targets;
}
