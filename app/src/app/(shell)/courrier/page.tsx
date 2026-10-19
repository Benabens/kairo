import type { Metadata } from "next";
import { Courrier } from "@/components/mail/courrier";
import { fetchMailScreen } from "@/lib/mail-actions";

export const metadata: Metadata = { title: "Courrier" };

export default async function CourrierPage() {
  return <Courrier initial={await fetchMailScreen()} />;
}
