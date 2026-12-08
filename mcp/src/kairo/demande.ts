/**
 * Compétences demandées (migration 242) : ce que demandent les Offres du rôle d'une fiche cible et
 * la Prochaine compétence (`CONTEXT.md` › Leviers). Tout se compte en base (`skill_demand`,
 * `skill_demand_offers`, `security definer`, sous l'identité du compte) ; ici, la façade typée de
 * `app/src/lib/leviers/demand.ts` (copie générée dans `generated/training.ts`).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { fromDbError } from "../core/errors.js";
import * as gen from "./generated/training.js";
import { MISSING_CODES } from "./lecture.js";
import type { SkillPriority } from "./veille.js";

export type HeldFrom = "competences" | "cv";
export interface DemandSkill {
  key: string;
  label: string;
  offers: number;
  priority: SkillPriority | null;
  held: boolean;
}
export interface NextSkill {
  key: string;
  label: string;
  offers: number;
  priority: SkillPriority | null;
  basis: "offers" | "fiche";
}
export interface SkillDemand {
  role: string;
  words: string[];
  offers: number;
  skills: DemandSkill[];
  next: NextSkill | null;
  held: Record<string, HeldFrom>;
}
export interface DemandOffer {
  id: string;
  title: string;
  company: string | null;
  location: string | null;
  kind: string | null;
  postedOn: string | null;
}

export const whyNext = gen.whyNext as (d: SkillDemand) => string | null;
export const roleRule = gen.roleRule as (words: string[]) => string | null;
export const offersLabel = gen.offersLabel as (n: number) => string;

type Lu<T> = { disponible: true; value: T } | { disponible: false };

async function call(sb: SupabaseClient, fn: string, args: Record<string, unknown>): Promise<Lu<unknown>> {
  const { data, error } = await sb.rpc(fn, args);
  if (error) {
    if (MISSING_CODES.has(error.code ?? "")) return { disponible: false };
    throw fromDbError(error);
  }
  return { disponible: true, value: data };
}

/** `skill_demand` : fonction absente (242 pas appliquée) = indisponible ; réponse illisible = erreur. */
export async function readDemand(sb: SupabaseClient, role: string, post: string | null): Promise<Lu<SkillDemand>> {
  const lu = await call(sb, "skill_demand", { p_role: role, p_post: post });
  if (!lu.disponible) return lu;
  const d = gen.parseDemand(lu.value) as SkillDemand | null;
  if (!d) throw new Error("skill_demand : réponse illisible");
  return { disponible: true, value: d };
}

/** `skill_demand_offers` : les Offres du rôle qui citent `skill` (toutes si null), les plus récentes d'abord. */
export async function readDemandOffers(
  sb: SupabaseClient,
  role: string,
  skill: string | null,
  limit: number,
): Promise<Lu<{ total: number; offers: DemandOffer[] }>> {
  const lu = await call(sb, "skill_demand_offers", { p_role: role, p_skill: skill, p_limit: limit });
  if (!lu.disponible) return lu;
  const o = gen.parseDemandOffers(lu.value) as { total: number; offers: DemandOffer[] } | null;
  if (!o) throw new Error("skill_demand_offers : réponse illisible");
  return { disponible: true, value: o };
}
