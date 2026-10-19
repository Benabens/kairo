import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { InterviewDetail } from "@/components/interviews/interview-detail";
import { fetchInterview } from "@/lib/interviews/actions";

export const metadata: Metadata = { title: "Entretien" };

export default async function EntretienPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const record = await fetchInterview(id);
  if (!record.available) {
    return (
      <div className="scroll">
        <div className="page iv-page">
          <p className="iv-unavail" role="status">Les entretiens ne sont pas encore disponibles. Réessaie plus tard.</p>
        </div>
      </div>
    );
  }
  if (!record.value) notFound();
  // `key` : une autre fiche repart de son propre état.
  return <InterviewDetail key={record.value.interview.id} initial={record.value} />;
}
