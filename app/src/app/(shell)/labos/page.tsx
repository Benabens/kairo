import type { Metadata } from "next";
import { LabosPage } from "@/components/labos/labos-page";
import { readLabos } from "@/lib/research-server";

export const metadata: Metadata = { title: "Labos" };

/**
 * Labos (chantier du 26/10/2026) : les programmes de recherche d'été lus sur leur page
 * officielle, et l'éligibilité du compte pour chacun (docs/recherche/RAPPORT.md).
 */
export default async function Labos() {
  return <LabosPage programs={await readLabos()} />;
}
