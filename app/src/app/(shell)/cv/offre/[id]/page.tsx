import type { Metadata } from "next";
import { AdaptPage } from "@/components/cv/adapt-page";

export const metadata: Metadata = { title: "Adapter mon CV" };

export default async function AdaptCvPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <AdaptPage target={{ kind: "offer", opportunityId: id }} />;
}
