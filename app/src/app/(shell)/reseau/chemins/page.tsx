import type { Metadata } from "next";
import { Suspense } from "react";
import { CheminsPage } from "@/components/reseau/chemins-page";
import { loadChemins } from "@/lib/reseau/paths-actions";

export const metadata: Metadata = { title: "Chemins · Réseau" };

export default function ReseauCheminsPage() {
  // La colonne de côté part dès la requête, sans être attendue (chantier perf-donnees, 27/11). La
  // recherche (?entreprise=) reste lue par l'écran : elle passe par la limite de débit, qu'un
  // préchargement au survol ne doit pas consommer.
  const side = loadChemins();
  // useSearchParams (?entreprise=, ?offre=) : frontière Suspense exigée par Next.
  return (
    <Suspense fallback={null}>
      <CheminsPage preload={side} />
    </Suspense>
  );
}
