/**
 * Administration › Support (admin v3) : règles pures de la page `/admin/support`. Le corps des messages
 * n'est pas gardé en base et l'app ne lit jamais Gmail : la page n'est pas une boîte de réception, c'est
 * l'endroit des états de compte qui appellent une réponse (suppressions, suspensions) et des gestes faits
 * pour quelqu'un (lus du journal). Les liens vers Gmail restent dans `support.ts`. Testé dans
 * `lib/__tests__/admin-support-page.test.mts`.
 */
import { deletionRows, whenLabel, type Blocked, type Deletion } from "./health";
import { auditFamily, JOURNAL_LIMIT, journalDays, type JournalLine, type JournalRow } from "./journal";

const plural = (n: number, one: string, many: string): string => `${n} ${n > 1 ? many : one}`;

/** Une suppression arrêtée : la fenêtre de `deletionRows` (Santé), seule règle ; ici on ne fait que la lire. */
const isStopped = (d: { state: string }): boolean => d.state === "Arrêtée";

/** Combien de suppressions sont arrêtées : le compte existe encore, la personne attend. */
export function stoppedCount(deletions: Deletion[], now: Date): number {
  return deletionRows(deletions, now).filter(isStopped).length;
}

/**
 * La phrase de tête : ce qui attend sur les comptes. Rouge pour une suppression arrêtée (le compte existe
 * encore, la personne attend) ; un compte suspendu ou une suppression en cours est un état, pas une alerte.
 * `null` : la base ne sait pas encore les lire (sans la 248), la phrase le dit au lieu d'afficher zéro.
 */
export function supportReading(support: { deletions: Deletion[]; blocked: Blocked[] } | null, now: Date): { tone: "ok" | "fail"; text: string } {
  if (!support) return { tone: "ok", text: "Les suppressions et les comptes suspendus ne sont pas encore lisibles en base." };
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
  return deletionRows(list, now).sort((a, b) => Number(isStopped(b)) - Number(isStopped(a)) || Date.parse(b.startedAt) - Date.parse(a.startedAt));
}

/** Gestes de support montrés sur la page ; le reste se lit dans le journal. */
export const SUPPORT_GESTURES_SHOWN = 8;

export interface SupportGesture extends JournalLine {
  /** « aujourd’hui à 10:02 », « hier à 23:40 » (heure de Zurich). */
  when: string;
}

/** Les gestes faits pour quelqu'un (mois offerts, suspensions, vues lecture seule, suppressions), les plus récents d'abord. */
export function supportGestures(rows: JournalRow[], now: Date): SupportGesture[] {
  const mine = rows.filter((r) => auditFamily(r.action) === "comptes").slice(0, SUPPORT_GESTURES_SHOWN);
  return journalDays(mine, now).flatMap((d) => d.lines.map((l) => ({ ...l, when: whenLabel(l.at, now) })));
}

/** Liste vide : comment elle se remplit ; à la limite du journal (`total` gestes lus), ce qu'on ne voit plus. */
export function supportGesturesEmpty(total: number): string {
  return total >= JOURNAL_LIMIT
    ? `Aucun geste de support parmi les ${JOURNAL_LIMIT} derniers gestes du journal ; les plus anciens ne se lisent plus ici.`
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
