import type { Metadata } from "next";
import { CompaniesPage } from "@/components/companies/companies-page";
import { readBookExtras } from "@/lib/company-book-server";

export const metadata: Metadata = { title: "Entreprises" };

/**
 * Entreprises (demande de Ben du 21/10/2026) : toutes ses candidatures, par entreprise, dans un
 * seul tableau que Ctrl+F parcourt en entier. `?q=` pré-remplit le filtre (lien depuis une offre).
 */
export default async function EntreprisesPage({ searchParams }: { searchParams: Promise<{ q?: string | string[] }> }) {
  const [{ q }, extras] = await Promise.all([searchParams, readBookExtras()]);
  const query = (Array.isArray(q) ? q[0] : q)?.slice(0, 120) ?? "";
  return <CompaniesPage interviews={extras.interviews} names={extras.names} initialQuery={query} />;
}
