/**
 * Ce que la page Entreprises lit à chaque visite, sous la session du compte (RLS) : ses entretiens
 * notés (142, sans contenu) et les noms en clair de ses organisations du Réseau (024). Le reste
 * (candidatures, étapes, délais, alias) est déjà dans le store du shell. Jamais bloquant : une
 * lecture qui échoue rend une liste vide, la page s'affiche avec ce que le store sait.
 */
import "server-only";
import { readInterviewTraces, readOrganizationNames } from "./company-history-db";
import type { InterviewTrace } from "./company-history";
import { demoTraces } from "./data";
import { MOCK_ORGANIZATION_NAMES } from "./mock-data";
import { serverSupabase } from "./server-supabase";

export interface BookExtras {
  interviews: InterviewTrace[];
  names: string[][];
}

export async function readBookExtras(): Promise<BookExtras> {
  const sb = await serverSupabase();
  if (!sb) {
    // Démo (sans Supabase) : les entretiens de la démo et les noms de son organisation Amazon.
    return { interviews: demoTraces(), names: MOCK_ORGANIZATION_NAMES };
  }
  const [interviews, names] = await Promise.all([readInterviewTraces(sb), readOrganizationNames(sb)]);
  return { interviews, names };
}
