/**
 * Ce que la page Labos lit à chaque visite, sous la session du compte. Démo (sans Supabase) :
 * les programmes de la démo, lus sur leurs vraies pages le 26/10/2026.
 */
import "server-only";
import { MOCK_RESEARCH_PROGRAMS } from "./mock-research";
import type { ProgramView } from "./research";
import { readResearchPrograms } from "./research-db";
import { serverSupabase } from "./server-supabase";

export async function readLabos(): Promise<ProgramView[] | null> {
  const sb = await serverSupabase();
  if (!sb) return MOCK_RESEARCH_PROGRAMS;
  return readResearchPrograms(sb);
}
