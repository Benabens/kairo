"use client";

/**
 * Noter une réponse de 1 (raté) à 4 (facile). Sous chaque note, le jour où la question
 * reviendrait : le même calcul que la base gardera (`nextPassage`), fait ici pour le montrer.
 */
import { nextPassage } from "@/lib/training/items";
import { GRADE_LABELS, GRADES, type LastPassage } from "@/lib/training/plan";
import type { Grade } from "@/lib/training/fsrs";

export function intervalLabel(days: number): string {
  if (days <= 1) return "demain";
  if (days < 30) return `dans ${days} j`;
  const months = Math.round(days / 30);
  return months >= 12 ? "dans un an" : `dans ${months} mois`;
}

export function GradeButtons({
  last,
  today,
  onGrade,
  disabled,
  keys = true,
  label = "Noter ta réponse",
}: {
  last: LastPassage | null;
  today: string;
  onGrade: (grade: Grade) => void;
  disabled?: boolean;
  /** Montrer les touches 1 à 4 (la page les écoute). */
  keys?: boolean;
  label?: string;
}) {
  return (
    <div className="trg" role="group" aria-label={label}>
      {GRADES.map((g) => {
        const days = nextPassage(last, g, today).interval_days;
        return (
          <button
            key={g}
            type="button"
            className={`trg-b g-${g}`}
            onClick={() => onGrade(g)}
            disabled={disabled}
            aria-keyshortcuts={keys ? String(g) : undefined}
            aria-label={`${GRADE_LABELS[g]} : revient ${intervalLabel(days)}`}
          >
            <span className="trg-l">
              {GRADE_LABELS[g]}
              {keys ? <kbd aria-hidden="true">{g}</kbd> : null}
            </span>
            <span className="trg-d" aria-hidden="true">{intervalLabel(days)}</span>
          </button>
        );
      })}
    </div>
  );
}
