import type { Metadata } from "next";
import { Today } from "@/components/today/today";
import { getServerTodaySlice, getServerTodos, serverSpace } from "@/lib/data-server";

export const metadata: Metadata = { title: "Aujourd'hui" };

export default async function HomePage() {
  // Échéances et meilleurs signaux de l'espace du cookie ; le reste (candidatures,
  // compteurs) est déjà dans le shell.
  const space = await serverSpace();
  const [seed, todos] = await Promise.all([getServerTodaySlice(space), getServerTodos()]);
  return <Today seed={seed} todoSeed={todos} />;
}
