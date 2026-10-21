import type { Metadata } from "next";
import { CompaniesPage } from "@/components/companies/companies-page";
import { readBookExtras } from "@/lib/company-book-server";

export const metadata: Metadata = { title: "Entreprises" };

type Param = string | string[] | undefined;
const one = (v: Param): string => ((Array.isArray(v) ? v[0] : v) ?? "").slice(0, 120);

/**
 * Entreprises (demande de Ben du 21/10/2026) : toutes ses candidatures, par entreprise, dans un
 * seul tableau que Ctrl+F parcourt en entier. `?entreprise=` montre une entreprise exactement (lien
 * depuis une offre, ⌘K) ; `?q=` pré-remplit le filtre.
 */
export default async function EntreprisesPage({ searchParams }: { searchParams: Promise<{ q?: Param; entreprise?: Param }> }) {
  const [params, extras] = await Promise.all([searchParams, readBookExtras()]);
  return <CompaniesPage interviews={extras.interviews} names={extras.names} initialQuery={one(params.q)} initialCompany={one(params.entreprise)} />;
}
