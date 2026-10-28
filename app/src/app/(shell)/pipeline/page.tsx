import type { Metadata } from "next";
import { Funnel } from "@/components/pipeline/funnel";
import { readBookExtras } from "@/lib/company-book-server";

export const metadata: Metadata = { title: "Pipeline" };

/**
 * Le Pipeline en entonnoir (choix de Ben du 28/10/2026) : sa liste est le tableau d'Entreprises,
 * qui lit les mêmes compléments (entretiens notés, noms des organisations du Réseau).
 */
export default async function PipelinePage() {
  const extras = await readBookExtras();
  return <Funnel interviews={extras.interviews} names={extras.names} />;
}
