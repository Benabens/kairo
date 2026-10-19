import type { Metadata } from "next";
import { Suspense } from "react";
import { CheminsPage } from "@/components/reseau/chemins-page";

export const metadata: Metadata = { title: "Chemins · Réseau" };

export default function ReseauCheminsPage() {
  // useSearchParams (?entreprise=, ?offre=) : frontière Suspense exigée par Next.
  return (
    <Suspense fallback={null}>
      <CheminsPage />
    </Suspense>
  );
}
