/**
 * Leviers en base (`public.levier`, migration 180) — lus avec le chargement du shell (l'agenda
 * en a besoin partout), écrits par les actions serveur. Le client est injecté (cookies du
 * compte) : la RLS ne rend que ses lignes.
 *
 * Sans la 180 : `readLeviers` rend null (« pas encore disponible ») et rien d'autre ne change ;
 * une écriture répond « indisponible » — jamais une panne de l'écran.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { LEVIER_COLUMNS, LEVIERS_MAX, fromRow, toRow, type Levier, type LevierRow } from "./levier";

function isMissing(error: { code?: string }): boolean {
  return error.code === "PGRST202" || error.code === "PGRST205" || error.code === "42P01" || error.code === "42883";
}

export const LEVIERS_UNAVAILABLE = "Les leviers ne sont pas encore disponibles. Réessaie plus tard.";

/** Le message d'une écriture refusée, dans les mots de la page (le message de la base ne l'est pas). */
function writeError(error: { code?: string; message: string }): string {
  if (isMissing(error)) return LEVIERS_UNAVAILABLE;
  if (error.message.includes("levier_cap")) return `${LEVIERS_MAX} leviers au plus : supprime ceux qui ne servent plus pour en ajouter.`;
  if (error.message.includes("levier_suggestion_unique")) return "Cette suggestion est déjà dans tes leviers.";
  if (error.code === "23503") return "Ce que tu as lié n'existe plus. Recharge la page.";
  return error.message;
}

/** Les leviers du compte ; null quand la table n'existe pas encore (jamais bloquant). */
export async function readLeviers(sb: SupabaseClient): Promise<Levier[] | null> {
  try {
    const { data, error } = await sb.from("levier").select(LEVIER_COLUMNS).order("next_day", { ascending: true, nullsFirst: false }).limit(LEVIERS_MAX);
    if (error) {
      if (!isMissing(error)) console.warn("[kairo/leviers] leviers illisibles :", error.message);
      return isMissing(error) ? null : [];
    }
    return ((data ?? []) as LevierRow[]).map(fromRow);
  } catch (err) {
    console.warn("[kairo/leviers] leviers illisibles :", err instanceof Error ? err.message : err);
    return [];
  }
}

/** Écrit le levier (créé par l'app avec son identifiant, ou modifié). */
export async function writeLevier(sb: SupabaseClient, l: Levier): Promise<void> {
  const { error } = await sb.from("levier").upsert({ id: l.id, ...toRow(l) }, { onConflict: "id" });
  if (error) throw new Error(writeError(error));
}

export async function deleteLevier(sb: SupabaseClient, id: string): Promise<void> {
  const { error } = await sb.from("levier").delete().eq("id", id);
  if (error) throw new Error(writeError(error));
}
