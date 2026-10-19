import type { Metadata } from "next";
import { PrepPage } from "@/components/cv/prep-page";

export const metadata: Metadata = { title: "Préparer l'entretien" };

export default async function PrepareInterviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <PrepPage applicationId={id} />;
}
