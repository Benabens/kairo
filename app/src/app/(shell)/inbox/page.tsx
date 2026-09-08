import type { Metadata } from "next";
import { InboxFeed } from "@/components/inbox/inbox-feed";

export const metadata: Metadata = { title: "Inbox" };

export default function InboxPage() {
  return <InboxFeed />;
}
