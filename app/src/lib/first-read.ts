/**
 * Première lecture d'un compte : tant qu'AUCUNE offre d'un espace n'a été notée pour lui,
 * une boîte vide ne veut pas dire « rien à trier » — elle veut dire « pas encore lu ».
 * Un nouveau compte y passe juste après son accueil ; le dire, au lieu d'un faux « Inbox zéro ».
 */
import { formatCount } from "./format";
import type { LlmJob } from "./types";

export interface FirstRead {
  title: string;
  body: string;
  /** La notation de ce compte est enfilée ou tourne. */
  running: boolean;
}

const OPEN = new Set(["queued", "waiting", "running"]);

/**
 * `null` dès qu'une offre de l'espace porte une note (même 0) pour ce compte, ou qu'il
 * n'y a rien à lire. Sinon le message de l'état vide, selon que la notation est lancée.
 */
export function firstRead(
  counts: { relevant: number; dropped: number; unscored: number },
  jobs: readonly Pick<LlmJob, "kind" | "status">[],
): FirstRead | null {
  if (counts.relevant > 0 || counts.dropped > 0 || counts.unscored === 0) return null;
  const n = formatCount(counts.unscored);
  const s = counts.unscored > 1 ? "s" : "";
  const running = jobs.some((j) => (j.kind === "score" || j.kind === "rescore") && OPEN.has(j.status));
  return running
    ? {
        running,
        title: "Notation en cours.",
        body: `${n} offre${s} à lire avec ton profil. Les mieux notées apparaîtront ici.`,
      }
    : {
        running,
        title: "Pas encore de note.",
        body: `${n} offre${s} attend${counts.unscored > 1 ? "ent" : ""} d'être lue${s} avec ton profil. Elles apparaîtront ici une fois notées.`,
      };
}
