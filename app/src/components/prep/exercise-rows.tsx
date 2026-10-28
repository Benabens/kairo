/** Une liste d'exercices inventés du catalogue, chacun avec « S'entraîner ». */
import Link from "next/link";
import { DIFFICULTY_LABELS } from "@/lib/interviews/model";
import type { CatalogExercise } from "@/lib/prep/types";
import { Icon } from "@/components/ui/icons";

export function ExerciseRows({ exercises, from, summaries = true }: { exercises: CatalogExercise[]; from?: string; summaries?: boolean }) {
  return (
    <ul className={`prep-ex-list${summaries ? " prep-ex-rows" : ""}`}>
      {exercises.map((e) => (
        <li key={e.key}>
          <span className="t">
            {e.title}
            {summaries ? <span className="hint">{e.summary}</span> : null}
          </span>
          <span className="hint">{DIFFICULTY_LABELS[e.difficulty]} · {e.timeLimitMinutes} min</span>
          <Link className="btn btn-ghost btn-sm" href={`/entrainement/preparation/exercices/${e.key}${from ? `?de=${from}` : ""}`}>
            <Icon name="code" size={13} /> S&apos;entraîner
          </Link>
        </li>
      ))}
    </ul>
  );
}
