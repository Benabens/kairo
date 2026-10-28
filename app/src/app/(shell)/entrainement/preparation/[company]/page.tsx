import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CompanyPrepView } from "@/components/prep/company-prep";
import { fetchCompanyPrep } from "@/lib/prep/actions";
import { companyByKey } from "@/lib/prep/catalog";

export async function generateMetadata({ params }: { params: Promise<{ company: string }> }): Promise<Metadata> {
  const entry = companyByKey((await params).company);
  return { title: entry ? `Préparation · ${entry.name}` : "Préparation" };
}

export default async function CompanyPreparationPage({ params }: { params: Promise<{ company: string }> }) {
  const entry = companyByKey((await params).company);
  if (!entry) notFound();
  return <CompanyPrepView key={entry.key} entry={entry} prep={await fetchCompanyPrep(entry.key)} />;
}
