/**
 * Réglages du tableau du Pipeline en base (`pipeline_pref`, migration 120) : une ligne par
 * compte, lue avec le chargement du shell, écrite quand la personne change un réglage.
 * Le client est injecté (cookies du compte : la RLS ne rend que sa ligne).
 *
 * Table absente — la 120 n'est pas encore appliquée : le tableau par défaut, sans erreur,
 * et un changement ne tient que le temps de la page.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { DEFAULT_PIPELINE_PREFS, parsePipelinePrefs, type PipelinePrefs } from "./pipeline-board";

function isMissingTable(error: { code?: string }): boolean {
  return error.code === "PGRST205" || error.code === "42P01";
}

/** Jamais bloquant : une lecture qui échoue rend le tableau par défaut. */
export async function readPipelinePrefs(sb: SupabaseClient): Promise<PipelinePrefs> {
  try {
    const { data, error } = await sb.from("pipeline_pref").select("prefs").limit(1);
    if (error) {
      if (!isMissingTable(error)) console.warn("[kairo/pipeline] réglages du tableau illisibles :", error.message);
      return DEFAULT_PIPELINE_PREFS;
    }
    return parsePipelinePrefs((data as { prefs: unknown }[] | null)?.[0]?.prefs);
  } catch (err) {
    console.warn("[kairo/pipeline] réglages du tableau illisibles :", err instanceof Error ? err.message : err);
    return DEFAULT_PIPELINE_PREFS;
  }
}

/**
 * Crée ou remplace la ligne du compte (`user_id` = `auth.uid()` par défaut de la colonne).
 * La ligne entière : deux onglets qui règlent en même temps, le dernier écrit l'emporte.
 * Table pas encore là : rien n'est gardé, et ce n'est pas une erreur.
 */
export async function writePipelinePrefs(sb: SupabaseClient, prefs: unknown): Promise<void> {
  const { error } = await sb
    .from("pipeline_pref")
    .upsert({ prefs: parsePipelinePrefs(prefs), updated_at: new Date().toISOString() }, { onConflict: "user_id" });
  if (error && !isMissingTable(error)) throw new Error(error.message);
}
