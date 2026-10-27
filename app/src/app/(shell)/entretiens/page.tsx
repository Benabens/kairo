import type { Metadata } from "next";
import { InterviewsPage } from "@/components/interviews/interviews-page";
import { fetchInterviews } from "@/lib/interviews/actions";
import { isKind } from "@/lib/interviews/model";

export const metadata: Metadata = { title: "Entretiens" };

export default async function EntretiensPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  // Lu au serveur, sous la session du compte (RLS) : l'écran arrive rempli.
  const [initial, sp] = await Promise.all([fetchInterviews(), searchParams]);
  return <InterviewsPage initial={initial} kind={isKind(sp.type) ? sp.type : null} sort={sp.tri === "type" ? "type" : "date"} />;
}
