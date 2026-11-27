import type { Metadata } from "next";
import { Today } from "@/components/today/today";
import { getServerTodaySlice, serverSpace } from "@/lib/data-server";
import { fetchPrepReminders } from "@/lib/prep/actions";

export const metadata: Metadata = { title: "Aujourd'hui" };

export default async function HomePage() {
  // Meilleurs signaux de l'espace du cookie ; le reste (candidatures, échéances, compteurs) est
  // déjà dans le shell.
  // Les rappels de préparation (« À faire ») partent avec, sans être attendus (chantier perf-donnees, 27/11).
  const prep = fetchPrepReminders().catch(() => []);
  const space = await serverSpace();
  return <Today seed={await getServerTodaySlice(space)} prep={prep} />;
}
