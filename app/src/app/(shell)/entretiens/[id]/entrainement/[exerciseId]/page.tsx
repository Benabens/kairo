import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PracticeWorkspace } from "@/components/interviews/practice-workspace";
import { fetchAttempts, fetchInterview } from "@/lib/interviews/actions";
import { canPractice } from "@/lib/interviews/practice";

export const metadata: Metadata = { title: "S'entraîner" };

export default async function EntrainementPage({ params }: { params: Promise<{ id: string; exerciseId: string }> }) {
  const { id, exerciseId } = await params;
  const [record, attempts] = await Promise.all([fetchInterview(id), fetchAttempts(exerciseId)]);
  if (!record.available) {
    return (
      <div className="scroll">
        <div className="page iv-page">
          <p className="iv-unavail" role="status">Les entretiens ne sont pas encore disponibles. Réessaie plus tard.</p>
        </div>
      </div>
    );
  }
  const rec = record.value;
  const position = rec ? rec.exercises.findIndex((e) => e.id === exerciseId) : -1;
  if (!rec || position < 0) notFound();
  if (!canPractice(rec.interview.language)) {
    return (
      <div className="scroll">
        <div className="page iv-page">
          <p className="pr-blocked">S&apos;entraîner lance du Python dans ton navigateur ; cet entretien est en {rec.interview.language}.</p>
        </div>
      </div>
    );
  }
  const exercise = rec.exercises[position];
  const next = rec.exercises[position + 1] ?? null;
  return (
    <PracticeWorkspace
      key={exercise.id}
      interview={rec.interview}
      exercise={exercise}
      position={position}
      count={rec.exercises.length}
      next={next ? { id: next.id, title: next.title } : null}
      captures={rec.captures.filter((c) => c.exerciseId === exercise.id)}
      answers={rec.answers.filter((a) => a.exerciseId === exercise.id)}
      initialAttempts={attempts.ok ? attempts.value : []}
    />
  );
}
