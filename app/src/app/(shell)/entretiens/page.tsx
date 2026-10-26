import type { Metadata } from "next";
import { InterviewsPage } from "@/components/interviews/interviews-page";
import { fetchInterviews } from "@/lib/interviews/actions";

export const metadata: Metadata = { title: "Entretiens" };

export default async function EntretiensPage() {
  // Lu au serveur, sous la session du compte (RLS) : l'écran arrive rempli.
  return <InterviewsPage initial={await fetchInterviews()} />;
}
