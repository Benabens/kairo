import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PracticeWorkspace } from "@/components/interviews/practice-workspace";
import { DIFFICULTY_LABELS, type Exercise } from "@/lib/interviews/model";
import { fetchVariantPractice } from "@/lib/prep/actions";
import { resolveCompany, starterOf } from "@/lib/prep/catalog";
import { variantKey } from "@/lib/prep/db";

export const metadata: Metadata = { title: "S'entraîner" };

/** Un exercice inventé par l'IA de Kairo sur le modèle d'un des miens : à moi seul (RLS). */
export default async function VariantPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const practice = await fetchVariantPractice(id);
  const v = practice.variant;
  if (!v) notFound();
  const company = resolveCompany(v.source.company);
  const exercise: Exercise = {
    id: v.id,
    interviewId: "",
    position: 0,
    title: v.title,
    difficulty: v.difficulty,
    format: null,
    summary: v.summary,
    statement: v.statement,
    rules: v.rules,
    pitfalls: [],
    toPractice: [],
    signature: v.signature,
    starterCode: starterOf(v),
    oralPrompt: null,
    tests: practice.tests ?? v.exampleTests,
    timeLimitMinutes: v.timeLimitMinutes,
    readyAt: null,
  };
  const minutes = v.timeLimitMinutes ?? 20;
  return (
    <PracticeWorkspace
      key={v.id}
      source={{ kind: "invented", exerciseKey: variantKey(v.id) }}
      exercise={exercise}
      language="Python"
      defaultMinutes={minutes}
      crumbs={[
        { label: "Entretiens", href: "/entretiens" },
        { label: "Préparation", href: "/entretiens/preparation" },
        company ? { label: company.name, href: `/entretiens/preparation/${company.key}` } : { label: v.source.company || "Entreprise" },
        { label: v.title },
      ]}
      meta={[...(v.difficulty ? [DIFFICULTY_LABELS[v.difficulty]] : []), `Sur le modèle de « ${v.source.title} »`]}
      badge="Inventé pour toi par l'IA de Kairo"
      next={null}
      captures={[]}
      answers={[]}
      initialAttempts={practice.attempts}
    />
  );
}
