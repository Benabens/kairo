/**
 * Mes exercices chez une entreprise (privés) et ceux que l'IA de Kairo a inventés sur leur modèle,
 * pour moi seul : chacun se joue dans « S'entraîner ».
 */
import Link from "next/link";
import { DIFFICULTY_LABELS } from "@/lib/interviews/model";
import type { MyCompanyWork, Variant } from "@/lib/prep/db";
import { Icon } from "@/components/ui/icons";

type MyExercise = MyCompanyWork["exercises"][number];

export function MyExercises({ title, exercises, variants }: { title?: string; exercises: MyExercise[]; variants: Variant[] }) {
  const modelled = variants.filter((v) => exercises.some((e) => e.id === v.sourceExerciseId));
  const titleOf = (exerciseId: string) => exercises.find((e) => e.id === exerciseId)?.title ?? "";
  if (exercises.length === 0) return null;
  return (
    <>
      {title ? <h4>{title}</h4> : null}
      <ul className="prep-ex-list">
        {exercises.map((e) => (
          <li key={e.id}>
            <span className="t">{e.title}</span>
            <span className="hint">{e.answers ? `${e.answers} réponse${e.answers > 1 ? "s" : ""}` : ""}</span>
            <Link className="btn btn-ghost btn-sm" href={`/entretiens/${e.interviewId}/entrainement/${e.id}`}>
              <Icon name="code" size={13} /> S&apos;entraîner
            </Link>
          </li>
        ))}
      </ul>
      {modelled.length ? (
        <>
          <h4>
            Sur le modèle des tiens <span className="prep-badge">Inventés pour toi par l&apos;IA de Kairo</span>
          </h4>
          <ul className="prep-ex-list">
            {modelled.map((v) => (
              <li key={v.id}>
                <span className="t">
                  {v.title}
                  <span className="hint">D&apos;après « {titleOf(v.sourceExerciseId)} »</span>
                </span>
                <span className="hint">
                  {[v.difficulty ? DIFFICULTY_LABELS[v.difficulty] : null, v.timeLimitMinutes ? `${v.timeLimitMinutes} min` : null].filter(Boolean).join(" · ")}
                </span>
                <Link className="btn btn-ghost btn-sm" href={`/entrainement/preparation/variantes/${v.id}`}>
                  <Icon name="code" size={13} /> S&apos;entraîner
                </Link>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </>
  );
}
