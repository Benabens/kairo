import type { Metadata } from "next";
import { Suspense } from "react";
import { CvPage } from "@/components/cv/cv-page";
import { loadCv } from "@/lib/cv/actions";
import { adaptationsListAction, loadReview } from "@/lib/cv/adapt-actions";

export const metadata: Metadata = { title: "Mon CV" };

/**
 * Les trois lectures de l'écran partent ici, ensemble, dès la requête (chantier perf-donnees, 27/11) :
 * lancées au montage, les lignes attendaient l'écran puis le jury attendait les lignes (deux vagues
 * après l'affichage). Les promesses ne sont pas attendues : la page s'affiche, chaque bloc se remplit
 * à l'arrivée de la sienne, et l'écran repris du cache des écrans (30 s) arrive déjà rempli.
 */
export default function MonCvPage() {
  const preload = { cv: loadCv(), review: loadReview(), adaptations: adaptationsListAction() };
  // ?ligne= (la ligne ouverte) : useSearchParams exige une frontière Suspense.
  return (
    <Suspense fallback={null}>
      <CvPage preload={preload} />
    </Suspense>
  );
}
