import type { Metadata } from "next";
import { LabosPage } from "@/components/labos/labos-page";
import { readLabContactsPage, readLabos } from "@/lib/research-server";

export const metadata: Metadata = { title: "Labos" };

/**
 * Labos (chantier du 26/10/2026) : les programmes de recherche d'été lus sur leur page
 * officielle, et l'éligibilité du compte pour chacun ; et « Écrire à un labo » : les responsables
 * de labo que la personne a ajoutés, leurs publications et le brouillon (docs/recherche/RAPPORT.md).
 */
export default async function Labos() {
  const [programs, labs] = await Promise.all([readLabos(), readLabContactsPage()]);
  return <LabosPage programs={programs} labs={labs} />;
}
