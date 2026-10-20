/**
 * Échéances en base (`public.echeance`, migration 160) — lues avec le chargement du shell,
 * écrites par les actions serveur. Le client est injecté (cookies du compte) : la RLS ne rend
 * que ses lignes.
 *
 * Sans la 160 : `readEcheances` rend null (« pas encore disponible ») et l'agenda d'Aujourd'hui
 * revient à l'ancienne lecture (étapes datées de la timeline) ; une écriture répond
 * « indisponible » — jamais une panne de l'écran.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { ECHEANCE_COLUMNS, fromRow, toRow, type Echeance, type EcheanceRow } from "./echeance";

function isMissing(error: { code?: string }): boolean {
  return error.code === "PGRST202" || error.code === "PGRST205" || error.code === "42P01" || error.code === "42883";
}

export const ECHEANCES_UNAVAILABLE = "Les échéances ne sont pas encore disponibles. Réessaie plus tard.";

/** Les échéances du compte ; null quand la table n'existe pas encore (jamais bloquant). */
export async function readEcheances(sb: SupabaseClient): Promise<Echeance[] | null> {
  try {
    const { data, error } = await sb.from("echeance").select(ECHEANCE_COLUMNS).order("due_day", { ascending: true, nullsFirst: false }).limit(2000);
    if (error) {
      if (!isMissing(error)) console.warn("[kairo/agenda] échéances illisibles :", error.message);
      return isMissing(error) ? null : [];
    }
    return ((data ?? []) as EcheanceRow[]).map(fromRow);
  } catch (err) {
    console.warn("[kairo/agenda] échéances illisibles :", err instanceof Error ? err.message : err);
    return [];
  }
}

/** Écrit l'échéance (créée par l'app avec son identifiant, ou modifiée). */
export async function writeEcheance(sb: SupabaseClient, e: Echeance): Promise<void> {
  const { error } = await sb.from("echeance").upsert({ id: e.id, ...toRow(e), done_at: e.doneAt }, { onConflict: "id" });
  if (error) throw new Error(isMissing(error) ? ECHEANCES_UNAVAILABLE : error.message);
}

export async function deleteEcheance(sb: SupabaseClient, id: string): Promise<void> {
  const { error } = await sb.from("echeance").delete().eq("id", id);
  if (error) throw new Error(isMissing(error) ? ECHEANCES_UNAVAILABLE : error.message);
}

/**
 * Les alias explicites du Réseau (`reseau.organization_alias`, 024), une liste de clés par
 * organisation : le rattachement d'une entreprise du bilan à une candidature. Illisibles : aucun
 * (le nom seul rattache, jamais une ressemblance).
 */
export async function readAliasGroups(sb: SupabaseClient): Promise<string[][]> {
  try {
    const { data, error } = await sb.schema("reseau").from("organization_alias").select("organization_id, match_key").limit(5000);
    if (error || !data) return [];
    const groups = new Map<string, string[]>();
    for (const r of data as { organization_id: string; match_key: string }[]) {
      if (!r.match_key) continue;
      groups.set(r.organization_id, [...(groups.get(r.organization_id) ?? []), r.match_key]);
    }
    return [...groups.values()].filter((g) => g.length > 1);
  } catch {
    return [];
  }
}
