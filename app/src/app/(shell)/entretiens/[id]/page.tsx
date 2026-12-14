import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { InterviewDetail } from "@/components/interviews/interview-detail";
import { fetchInterview, fetchSpoken } from "@/lib/interviews/actions";
import { fetchInterviewRound } from "@/lib/prep/actions";

export const metadata: Metadata = { title: "Entretien" };

export default async function EntretienPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // Le tour de préparation (143) et la transcription (249) se lisent à part, en même temps : sans
  // l'une ou l'autre, la fiche s'affiche sans elle.
  const [record, round, spoken] = await Promise.all([fetchInterview(id), fetchInterviewRound(id), fetchSpoken(id)]);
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
  return <InterviewDetail key={record.value.interview.id} initial={record.value} initialRound={round} spoken={spoken} />;
}
