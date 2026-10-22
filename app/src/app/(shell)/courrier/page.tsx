import type { Metadata } from "next";
import { Courrier } from "@/components/mail/courrier";
import { fetchMailScreen } from "@/lib/mail-actions";
import { connectResult } from "@/lib/mail-gmail";

export const metadata: Metadata = { title: "Courrier" };

export default async function CourrierPage({ searchParams }: { searchParams: Promise<{ gmail?: string | string[] }> }) {
  const { gmail } = await searchParams;
  return <Courrier initial={await fetchMailScreen()} result={connectResult(typeof gmail === "string" ? gmail : null)} />;
}
