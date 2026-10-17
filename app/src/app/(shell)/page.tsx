import type { Metadata } from "next";
import { Today } from "@/components/today/today";
import { getServerDashboardSeries, getServerTodaySlice, serverSpace } from "@/lib/data-server";

export const metadata: Metadata = { title: "Aujourd'hui" };

export default async function HomePage() {
  // Échéances et meilleurs signaux de l'espace du cookie ; le reste (candidatures,
  // compteurs) est déjà dans le shell.
  const space = await serverSpace();
  const [seed, series] = await Promise.all([getServerTodaySlice(space), getServerDashboardSeries(space)]);
  return <Today seed={seed} seriesSeed={series} />;
}
