import type { Metadata } from "next";
import { EcheancesPage } from "@/components/agenda/echeances-page";

export const metadata: Metadata = { title: "Échéances" };

export default function Page() {
  return <EcheancesPage />;
}
