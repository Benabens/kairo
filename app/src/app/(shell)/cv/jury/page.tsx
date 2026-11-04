import type { Metadata } from "next";
import { AdaptPage } from "@/components/cv/adapt-page";

export const metadata: Metadata = { title: "Le jury sur ton CV" };

/** Le Crible : le jury lit le CV de base contre les Cibles, sans offre (refonte du 02/11). */
export default function CvJuryPage() {
  return <AdaptPage target={{ kind: "base" }} />;
}
