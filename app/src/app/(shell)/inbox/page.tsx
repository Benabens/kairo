import type { Metadata } from "next";
import { InboxFeed } from "@/components/inbox/inbox-feed";
import { getServerInboxSeed, serverSpace } from "@/lib/data-server";

export const metadata: Metadata = { title: "Inbox" };

export default async function InboxPage() {
  // La page arrive avec SA vue (réglages par défaut, espace du cookie) : les
  // 160 premières lignes et les compteurs, pas le catalogue. Tri, filtres et
  // « Afficher plus » redemandent une vue (action serveur).
  const seed = await getServerInboxSeed(await serverSpace());
  return <InboxFeed seed={seed} />;
}
