import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PracticeWorkspace } from "@/components/interviews/practice-workspace";
import { fetchAttempts, fetchInterview } from "@/lib/interviews/actions";
import { DIFFICULTY_LABELS } from "@/lib/interviews/model";
import { canPractice, defaultTimeLimitMinutes } from "@/lib/interviews/practice";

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
  const { interview } = rec;
  return (
    <PracticeWorkspace
      key={exercise.id}
      source={{ kind: "interview", interviewId: interview.id, exerciseId: exercise.id }}
      exercise={exercise}
      language={interview.language}
      defaultMinutes={defaultTimeLimitMinutes(exercise, interview, rec.exercises.length)}
      crumbs={[
        { label: "Entretiens", href: "/entretiens" },
        { label: interview.company, href: `/entretiens/${interview.id}` },
        { label: `Exercice ${position + 1} sur ${rec.exercises.length}` },
      ]}
      meta={[
        exercise.difficulty ? DIFFICULTY_LABELS[exercise.difficulty] : null,
        exercise.format,
        `${interview.company}${interview.title ? ` · ${interview.title}` : ""}`,
      ].filter((m): m is string => Boolean(m))}
      next={next ? { href: `/entretiens/${interview.id}/entrainement/${next.id}`, title: next.title } : null}
      captures={rec.captures.filter((c) => c.exerciseId === exercise.id)}
      answers={rec.answers.filter((a) => a.exerciseId === exercise.id)}
      initialAttempts={attempts.ok ? attempts.value : []}
    />
  );
}
