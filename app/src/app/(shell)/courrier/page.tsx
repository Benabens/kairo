import type { Metadata } from "next";
import { Courrier } from "@/components/mail/courrier";
import { fetchMailScreen } from "@/lib/mail-actions";
import { connectResult } from "@/lib/mail-gmail";

export const metadata: Metadata = { title: "Courrier" };

export default async function CourrierPage({ searchParams }: { searchParams: Promise<{ gmail?: string | string[]; mail?: string | string[] }> }) {
  const { gmail, mail } = await searchParams;
  // `?mail=<id>` : le Courrier s'ouvre sur cet e-mail (volet de lecture) — un lien vers un message précis.
  return <Courrier initial={await fetchMailScreen()} result={connectResult(typeof gmail === "string" ? gmail : null)} openMail={typeof mail === "string" ? mail : null} />;
}
