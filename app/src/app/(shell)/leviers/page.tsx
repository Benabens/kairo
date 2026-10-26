import type { Metadata } from "next";
import { LeviersPage } from "@/components/leviers/leviers-page";

export const metadata: Metadata = { title: "Leviers" };

type Param = string | string[] | undefined;

/**
 * Leviers (26/10/2026) : ce qui renforce le dossier, à côté des candidatures. Les leviers sont
 * lus avec le shell (l'agenda d'Aujourd'hui en a besoin partout) ; `?levier=` déplie celui qu'un
 * lien vise (Aujourd'hui, Échéances, la fiche d'un hackathon).
 */
export default async function Page({ searchParams }: { searchParams: Promise<{ levier?: Param }> }) {
  const params = await searchParams;
  const levier = (Array.isArray(params.levier) ? params.levier[0] : params.levier) ?? null;
  return <LeviersPage key={levier ?? "all"} focusId={levier ? levier.slice(0, 64) : null} />;
}
