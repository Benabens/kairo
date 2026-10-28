import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PracticeWorkspace } from "@/components/interviews/practice-workspace";
import { DIFFICULTY_LABELS } from "@/lib/interviews/model";
import { fetchInventedPractice } from "@/lib/prep/actions";
import { PRACTICE_TAG_LABELS, companyByKey, exerciseByKey, inventedExercise } from "@/lib/prep/catalog";

export const metadata: Metadata = { title: "S'entraîner" };

export default async function CatalogExercisePage({
  params,
  searchParams,
}: {
  params: Promise<{ exercise: string }>;
  searchParams: Promise<{ de?: string }>;
}) {
  const ex = exerciseByKey((await params).exercise);
  if (!ex) notFound();
  const from = companyByKey((await searchParams).de ?? "");
  const practice = await fetchInventedPractice(ex.key);
  const exercise = inventedExercise({ ...ex, id: ex.key }, practice.tests);
  return (
    <PracticeWorkspace
      key={ex.key}
      source={{ kind: "invented", exerciseKey: ex.key }}
      exercise={exercise}
      language="Python"
      defaultMinutes={ex.timeLimitMinutes}
      crumbs={[
        { label: "Entraînement", href: "/entrainement" },
        { label: "Préparation", href: "/entrainement/preparation" },
        ...(from ? [{ label: from.name, href: `/entrainement/preparation/${from.key}` }] : []),
        { label: ex.title },
      ]}
      meta={[DIFFICULTY_LABELS[ex.difficulty], ...ex.tags.map((t) => PRACTICE_TAG_LABELS[t])]}
      badge="Inventé par Kairo"
      next={null}
      captures={[]}
      answers={[]}
      initialAttempts={practice.attempts}
    />
  );
}
