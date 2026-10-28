import type { Metadata } from "next";
import { Today } from "@/components/today/today";
import { getServerTodaySlice, serverSpace } from "@/lib/data-server";

export const metadata: Metadata = { title: "Aujourd'hui" };

export default async function HomePage() {
  // Meilleurs signaux de l'espace du cookie ; le reste (candidatures, échéances, compteurs) est
  // déjà dans le shell.
  const space = await serverSpace();
  return <Today seed={await getServerTodaySlice(space)} />;
}
