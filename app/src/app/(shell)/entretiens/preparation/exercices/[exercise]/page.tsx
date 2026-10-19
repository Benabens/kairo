import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PracticeWorkspace } from "@/components/interviews/practice-workspace";
import { DIFFICULTY_LABELS, type Exercise } from "@/lib/interviews/model";
import { fetchCatalogPractice } from "@/lib/prep/actions";
import { catalogStarter, companyByKey, exerciseByKey } from "@/lib/prep/catalog";

export const metadata: Metadata = { title: "S'entraîner" };

const FAMILIES = { "pandas-market": "Code sur données de marché", probability: "Probabilités", statistics: "Statistiques", "market-making": "Tenue de marché" } as const;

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
  const practice = await fetchCatalogPractice(ex.key);
  // Un exercice inventé, présenté comme un exercice de « S'entraîner » : mes tests s'il y en a,
  // sinon les tests d'exemple.
  const exercise: Exercise = {
    id: ex.key,
    interviewId: "",
    position: 0,
    title: ex.title,
    difficulty: ex.difficulty,
    format: null,
    summary: ex.summary,
    statement: ex.statement,
    rules: ex.rules,
    pitfalls: [],
    toPractice: [],
    signature: ex.signature,
    starterCode: catalogStarter(ex),
    oralPrompt: null,
    tests: practice.tests ?? ex.exampleTests,
    timeLimitMinutes: ex.timeLimitMinutes,
    readyAt: null,
  };
  return (
    <PracticeWorkspace
      key={ex.key}
      source={{ kind: "catalog", exerciseKey: ex.key }}
      exercise={exercise}
      language="Python"
      defaultMinutes={ex.timeLimitMinutes}
      crumbs={[
        { label: "Entretiens", href: "/entretiens" },
        { label: "Préparation", href: "/entretiens/preparation" },
        ...(from ? [{ label: from.name, href: `/entretiens/preparation/${from.key}` }] : []),
        { label: ex.title },
      ]}
      meta={[DIFFICULTY_LABELS[ex.difficulty], ...ex.tags.map((t) => FAMILIES[t])]}
      badge="Inventé par Kairo"
      next={null}
      captures={[]}
      answers={[]}
      initialAttempts={practice.attempts}
    />
  );
}
