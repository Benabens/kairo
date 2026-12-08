/**
 * Compétences demandées (242) — lectures de l'app sous la session du compte. Deux fonctions
 * `security definer` rendent un agrégat (≤ 30 compétences, ≤ 50 offres) : jamais d'annonce
 * entière ni de catalogue côté app (quota d'egress). Sans la 242 (fonction absente) ou sans accès,
 * le bloc ne s'affiche pas : `null`, jamais d'erreur à l'écran.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { parseDemand, parseDemandOffers, type DemandOffers, type SkillDemand } from "./demand";

/** Fonction inconnue de PostgREST (242 pas encore appliquée) ou de Postgres. */
const missingFunction = (code?: string) => code === "PGRST202" || code === "42883";

/** Une lecture refusée masque le bloc ; seule une erreur inattendue (ni 242 absente, ni accès) se journalise. */
function hidden(error: { code?: string }): null {
  if (!missingFunction(error.code) && error.code !== "42501") console.warn("[kairo/demande] lecture refusée :", error.code ?? "sans code");
  return null;
}

/** Ce que demandent les Offres du rôle d'une fiche cible (priorités lues sur la fiche `post`). */
export async function readDemand(sb: SupabaseClient, role: string, post: string | null): Promise<SkillDemand | null> {
  const { data, error } = await sb.rpc("skill_demand", { p_role: role, p_post: post });
  if (error) return hidden(error);
  return parseDemand(data);
}

/** Les Offres du rôle qui citent `skill` (toutes si `null`), les plus récentes d'abord. */
export async function readDemandOffers(
  sb: SupabaseClient,
  role: string,
  skill: string | null,
  limit: number,
): Promise<DemandOffers | null> {
  const { data, error } = await sb.rpc("skill_demand_offers", { p_role: role, p_skill: skill, p_limit: limit });
  if (error) return hidden(error);
  return parseDemandOffers(data);
}
