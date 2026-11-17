/** Les lignes de `training_review` (221) telles que l'app les lit : pur, partagé par la banque et l'entraînement. */
import type { Grade } from "./fsrs";
import type { ReviewRow } from "./items";

export const TRAINING_REVIEW_COLS = "id,exercise_id,real_key,grade,reviewed_on,reviewed_at,stability,difficulty,due_on,feedback,origin";

type Row = Record<string, unknown>;
const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);
const day = (v: unknown): string => (typeof v === "string" ? v.slice(0, 10) : "");

/** Un passage tel que l'app le montre (historique) : la note, le retour écrit, d'où il vient. */
export interface PassageView extends ReviewRow {
  id: string;
  feedback: string | null;
  origin: "app" | "mcp";
}

export function toReviewRow(r: Row): PassageView {
  const g = Number(r.grade);
  return {
    id: String(r.id ?? ""),
    feedback: str(r.feedback),
    origin: r.origin === "mcp" ? "mcp" : "app",
    exerciseId: str(r.exercise_id),
    realKey: str(r.real_key),
    grade: (g >= 1 && g <= 4 ? g : 1) as Grade,
    reviewedOn: day(r.reviewed_on),
    reviewedAt: String(r.reviewed_at ?? ""),
    stability: Number(r.stability),
    difficulty: Number(r.difficulty),
    dueOn: day(r.due_on),
  };
}
