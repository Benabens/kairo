/** Les étiquettes d'Entretiens : le type d'épreuve (partout) et l'état d'une question de la banque. */
import { KIND_LABELS, type InterviewKind } from "@/lib/interviews/model";
import { REVIEW_LABELS, type ReviewStatus } from "@/lib/questions/model";

/** Le type d'épreuve, toujours écrit en toutes lettres (test en ligne, entretien technique…). */
export function KindBadge({ kind }: { kind: InterviewKind }) {
  return <span className={`ivq-kind k-${kind}`}>{KIND_LABELS[kind]}</span>;
}

/** L'état d'une question : la couleur le dit, le mot le dit aussi. */
export function StateBadge({ status }: { status: ReviewStatus }) {
  return <span className={`ivq-state s-${status}`}>{REVIEW_LABELS[status]}</span>;
}
