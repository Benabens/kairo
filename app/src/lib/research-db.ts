/**
 * Lectures des programmes de recherche sous la session du compte (RLS, vue `my_opportunity`) :
 * le catalogue visible + SA lecture (note, éligibilité). Jamais bloquant : une lecture qui
 * échoue rend `null`, la page le dit.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { OPPORTUNITY_COLUMNS, toOpportunity, type OpportunityRow } from "./data";
import { parseEligibility } from "./eligibility";
import { parseResearch, type ProgramView, type ResearchFacts } from "./research";

const KIND = "research_program";
const COLUMNS = `${OPPORTUNITY_COLUMNS},requirements,fit_verdict,fit_gaps,fit_checked_at`;
/** Le registre en tient quelques dizaines : une seule page suffit, avec de la marge. */
const MAX_PROGRAMS = 400;

type ProgramRow = OpportunityRow & { requirements: unknown; fit_verdict: unknown; fit_gaps: unknown; fit_checked_at: unknown };

export function programView(row: ProgramRow): ProgramView {
  return { opportunity: toOpportunity(row), facts: parseResearch(row.requirements), eligibility: parseEligibility(row) };
}

/** Les programmes du compte ; `null` si la lecture a échoué (la page le dit). */
export async function readResearchPrograms(sb: SupabaseClient): Promise<ProgramView[] | null> {
  const { data, error } = await sb
    .from("my_opportunity")
    .select(COLUMNS)
    .eq("kind", KIND)
    .is("expired_at", null)
    .order("deadline", { ascending: true, nullsFirst: false })
    .limit(MAX_PROGRAMS);
  if (error) return null;
  return ((data ?? []) as unknown as ProgramRow[]).map(programView);
}

/** Ce que la page officielle d'un programme dit (fiche) ; null s'il n'a jamais été lu. */
export async function readResearchFacts(sb: SupabaseClient, opportunityId: string): Promise<ResearchFacts | null> {
  const { data, error } = await sb.from("my_opportunity").select("requirements").eq("id", opportunityId).maybeSingle();
  if (error || !data) return null;
  return parseResearch((data as { requirements: unknown }).requirements);
}
