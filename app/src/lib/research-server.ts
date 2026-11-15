/**
 * Ce que la page Labos lit à chaque visite, sous la session du compte. Démo (sans Supabase) :
 * les programmes de la démo, lus sur leurs vraies pages le 26/10/2026.
 */
import "server-only";
import { readLabContacts, type LabRead } from "./labs/db";
import { MOCK_LAB_CONTACTS } from "./labs/mock";
import { MOCK_RESEARCH_PROGRAMS } from "./mock-research";
import type { ProgramView } from "./research";
import { readResearchPrograms } from "./research-db";
import { serverSupabase } from "./server-supabase";

export async function readLabos(): Promise<ProgramView[] | null> {
  const sb = await serverSupabase();
  if (!sb) return MOCK_RESEARCH_PROGRAMS;
  return readResearchPrograms(sb);
}

/** « Écrire à un labo » : les responsables du compte, leurs publications et brouillons (211). */
export async function readLabContactsPage(): Promise<LabRead> {
  const sb = await serverSupabase();
  if (!sb) return { contacts: MOCK_LAB_CONTACTS };
  return readLabContacts(sb);
}
