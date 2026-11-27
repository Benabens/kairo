import type { Metadata } from "next";
import { EcheancesPage } from "@/components/agenda/echeances-page";
import { fetchPrepReminders } from "@/lib/prep/actions";

export const metadata: Metadata = { title: "Échéances" };

export default function Page() {
  // Les rappels de préparation partent dès la requête, sans être attendus (chantier perf-donnees, 27/11).
  return <EcheancesPage prep={fetchPrepReminders().catch(() => [])} />;
}
