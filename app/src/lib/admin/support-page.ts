/**
 * Administration › Support (admin v3) : règles pures de la page `/admin/support`. Le corps des messages
 * n'est pas gardé en base et l'app ne lit jamais Gmail : la page n'est pas une boîte de réception, c'est
 * l'endroit des états de compte qui appellent une réponse (suppressions, suspensions) et des gestes faits
 * pour quelqu'un (lus du journal). Les liens vers Gmail restent dans `support.ts`. Testé dans
 * `lib/__tests__/admin-support-page.test.mts`.
 */
import { notRead, plural } from "./admin-core";
import { deletionRows, deletionStopped, whenLabel, type Blocked, type Deletion } from "./health";
import { auditFamily, JOURNAL_LIMIT, journalDays, journalHref, type JournalLine, type JournalRow } from "./journal";


/**
 * Ce que la page sait de l'état des comptes, en trois cas nommés : lu ; fonction absente (base sans la
 * 248, rien d'anormal) ; lecture en échec (on le dit, on n'affiche ni zéro ni liste vide).
 */
export type SupportState = { kind: "read"; deletions: Deletion[]; blocked: Blocked[] } | { kind: "missing" } | { kind: "failed" };

/** Combien de suppressions sont arrêtées (règle unique : `deletionStopped`, dans `health.ts`). */
export function stoppedCount(deletions: Deletion[], now: Date): number {
  return deletions.filter((d) => deletionStopped(d, now)).length;
}

/**
 * La phrase de tête : ce qui attend sur les comptes. Rouge pour une suppression arrêtée (le compte existe
 * encore, la personne attend) ; un compte suspendu ou une suppression en cours est un état, pas une alerte.
 */
export function supportReading(support: SupportState, now: Date): { tone: "ok" | "warn" | "fail"; text: string } {
  if (support.kind === "missing") return { tone: "ok", text: "Les suppressions et les comptes suspendus ne sont pas encore lisibles en base." };
  if (support.kind === "failed") return { tone: "warn", text: notRead("Les suppressions et les comptes suspendus", "lus") };
  const stopped = stoppedCount(support.deletions, now);
  const running = support.deletions.length - stopped;
  const parts = [
    stopped ? plural(stopped, "suppression arrêtée", "suppressions arrêtées") : null,
    running ? plural(running, "suppression en cours", "suppressions en cours") : null,
    support.blocked.length ? plural(support.blocked.length, "compte suspendu", "comptes suspendus") : null,
  ].filter(Boolean);
  if (parts.length === 0) return { tone: "ok", text: "Rien à traiter sur les comptes : aucune suppression en cours, aucun compte suspendu." };
  return { tone: stopped ? "fail" : "ok", text: `${parts.join(", ")}.` };
}

/** Les suppressions arrêtées d'abord (ce sont elles qui attendent), puis les plus récentes. */
export function sortDeletions(list: Deletion[], now: Date): Deletion[] {
  return deletionRows(list, now).sort((a, b) => Number(b.stopped) - Number(a.stopped) || Date.parse(b.startedAt) - Date.parse(a.startedAt));
}

/** Gestes de support montrés sur la page ; le reste se lit dans le journal. */
export const SUPPORT_GESTURES_SHOWN = 8;

export interface SupportGesture extends JournalLine {
  /** « aujourd’hui à 10:02 », « hier à 23:40 » (heure de Zurich). */
  when: string;
}

/** « Tout le journal » depuis Support : le journal, déjà filtré sur les gestes de comptes. */
export const SUPPORT_JOURNAL_HREF = journalHref("comptes");

const VIEW_OPENED_THEN_CLOSED = "Vue lecture seule ouverte, puis fermée";

/**
 * Une vue lecture seule ouverte puis fermée est UN geste de support, pas deux : la fermeture prend
 * l'ouverture du même compte qui la précède immédiatement (aucune autre vue de ce compte entre les deux).
 * Rend, pour chaque ligne gardée, si elle porte les deux. `rows` va du plus récent au plus ancien.
 */
function pairViews(rows: JournalRow[]): { row: JournalRow; paired: boolean }[] {
  const dropped = new Set<number>();
  const paired = new Set<number>();
  rows.forEach((row, i) => {
    if (row.action !== "view_as_stop" || !row.target_user) return;
    const j = rows.findIndex((r, k) => k > i && r.target_user === row.target_user && (r.action === "view_as_start" || r.action === "view_as_stop"));
    if (j !== -1 && rows[j].action === "view_as_start" && !dropped.has(j)) {
      dropped.add(j);
      paired.add(i);
    }
  });
  return rows.flatMap((row, i) => (dropped.has(i) ? [] : [{ row, paired: paired.has(i) }]));
}

/** Les gestes faits pour quelqu'un (mois offerts, suspensions, vues lecture seule, suppressions), les plus récents d'abord. */
export function supportGestures(rows: JournalRow[], now: Date): SupportGesture[] {
  const mine = pairViews(rows.filter((r) => auditFamily(r.action) === "comptes")).slice(0, SUPPORT_GESTURES_SHOWN);
  const lines = journalDays(mine.map((m) => m.row), now).flatMap((d) => d.lines);
  return lines.map((l, i) => ({ ...l, text: mine[i].paired ? VIEW_OPENED_THEN_CLOSED : l.text, when: whenLabel(l.at, now) }));
}

/** Liste vide : comment elle se remplit ; à la limite du journal (`total` gestes lus), ce qu'on ne voit plus. */
export function supportGesturesEmpty(total: number): string {
  return total >= JOURNAL_LIMIT
    ? `Aucun geste de support parmi les ${JOURNAL_LIMIT} derniers gestes du journal. Il y en a peut-être de plus anciens : ils ne se lisent pas ici.`
    : "Aucun geste de support pour l’instant : offrir un mois, suspendre ou voir comme un compte s’inscrit ici.";
}

/** La règle `rate_limit_rule('support')` (migration 240), recopiée : aucune lecture gardée ne l'expose à
 *  l'admin, et la page ne fait pas un appel de plus pour une phrase. Un test la compare à la migration. */
export const SUPPORT_RATE = { max: 5, windowSeconds: 3600 } as const;

/** La fenêtre en mots : une heure aujourd'hui ; une autre fenêtre se dit en minutes plutôt que de mentir. */
const windowWords = (seconds: number): string => (seconds === 3600 ? "par heure" : `par tranche de ${Math.round(seconds / 60)} min`);

/** La limite du formulaire en une phrase (le titre du bloc porte déjà son nom). */
export function supportRateSentence(rate: { max: number; windowSeconds: number } = SUPPORT_RATE): string {
  return `Le formulaire accepte ${plural(rate.max, "message", "messages")} ${windowWords(rate.windowSeconds)} et par compte ; au-delà, il demande d’attendre.`;
}
