/**
 * Administration › Journal (admin v3) : règles pures de la page `/admin/journal`. Les gestes d'admin
 * (`admin_audit_recent`, 241) du plus récent au plus ancien, rangés par jour (heure de Zurich), avec un
 * filtre léger par famille gardé dans l'adresse (`?vue=`). La base rend 100 gestes au plus : la page le
 * dit, elle ne pagine pas. Testé dans `lib/__tests__/admin-journal.test.mts`.
 */
import { journalTarget } from "./accounts";
import { auditLabel } from "./admin-core";
import { ADMIN_HREF } from "./nav";

/** Ce que la base rend au plus (`admin_audit_recent` : `least(…, 100)`). */
export const JOURNAL_LIMIT = 100;

export type AuditFamily = "comptes" | "travaux" | "interrupteurs";

/** Les gestes connus du journal (`admin_audit_log.action`, 241 et 248), chacun dans sa famille. */
const FAMILY: Record<string, AuditFamily> = {
  gift_months: "comptes",
  block: "comptes",
  unblock: "comptes",
  view_as_start: "comptes",
  view_as_stop: "comptes",
  account_delete: "comptes",
  job_replay: "travaux",
  switch_set: "interrupteurs",
};

/** La famille d'un geste ; `null` pour un geste que cette version ne connaît pas (visible sous « Tous »). */
export function auditFamily(action: string): AuditFamily | null {
  return Object.hasOwn(FAMILY, action) ? FAMILY[action]! : null;
}

// ---------------------------------------------------------------------------------------------
// Vues : « Tous », puis une par famille ; la vue choisie est dans l'adresse.
// ---------------------------------------------------------------------------------------------
export type JournalView = "tous" | AuditFamily;

const VIEW_LABELS: Record<JournalView, string> = { tous: "Tous", comptes: "Comptes", travaux: "Travaux", interrupteurs: "Interrupteurs" };
const VIEWS = Object.keys(VIEW_LABELS) as JournalView[];

/** `?vue=` → la vue ; absente, inconnue ou répétée (la première compte) : « Tous ». */
export function readJournalView(raw: string | string[] | undefined): JournalView {
  const v = Array.isArray(raw) ? raw[0] : raw;
  return VIEWS.find((k) => k === v) ?? "tous";
}

export function journalHref(view: JournalView): string {
  return view === "tous" ? ADMIN_HREF.journal : `${ADMIN_HREF.journal}?vue=${view}`;
}

/** Les vues dans leur ordre fixe, chacune avec son nombre de gestes (une famille vide reste à sa place, à zéro). */
export function journalViews(rows: { action: string }[]): { key: JournalView; label: string; count: number }[] {
  return VIEWS.map((key) => ({ key, label: VIEW_LABELS[key], count: filterJournal(rows, key).length }));
}

export function filterJournal<T extends { action: string }>(rows: T[], view: JournalView): T[] {
  return view === "tous" ? rows : rows.filter((r) => auditFamily(r.action) === view);
}

// ---------------------------------------------------------------------------------------------
// Écran : un bloc par jour (heure de Zurich, comme Santé), une ligne par geste.
// ---------------------------------------------------------------------------------------------
/** Une ligne d'`admin_audit_recent` (241). */
export interface JournalRow {
  at: string;
  action: string;
  target_user: string | null;
  email: string | null;
  detail: Record<string, unknown> | null;
}

export interface JournalLine {
  key: string;
  at: string;
  /** « 10:02 » */
  time: string;
  /** « dimanche 13 décembre 2026 à 10:02 » : la date entière, en infobulle. */
  full: string;
  /** Le geste en mots (`auditLabel`), jamais son nom technique. */
  text: string;
  /** Pour qui : la fiche du compte, « compte supprimé » sans lien, ou `null` (geste sans compte). */
  target: { href: string | null; label: string } | null;
}

export interface JournalDay {
  /** « 2026-12-13 » */
  day: string;
  /** « Aujourd’hui », « Hier », « lundi 30 novembre », « mardi 30 décembre 2025 ». */
  label: string;
  lines: JournalLine[];
}

const ZONE = "Europe/Zurich";
const DAY_KEY = new Intl.DateTimeFormat("en-CA", { timeZone: ZONE, year: "numeric", month: "2-digit", day: "2-digit" });
const TIME = new Intl.DateTimeFormat("fr-FR", { timeZone: ZONE, hour: "2-digit", minute: "2-digit" });
const DAY_LONG = new Intl.DateTimeFormat("fr-FR", { timeZone: ZONE, weekday: "long", day: "numeric", month: "long" });
const DAY_LONG_YEAR = new Intl.DateTimeFormat("fr-FR", { timeZone: ZONE, weekday: "long", day: "numeric", month: "long", year: "numeric" });

function dayLabel(d: Date, day: string, today: string): string {
  const days = Math.round((Date.parse(day) - Date.parse(today)) / 86_400_000);
  if (days === 0) return "Aujourd’hui";
  if (days === -1) return "Hier";
  return day.slice(0, 4) === today.slice(0, 4) ? DAY_LONG.format(d) : DAY_LONG_YEAR.format(d);
}

/** Les gestes dans l'ordre reçu (du plus récent au plus ancien), un bloc par jour de Zurich. */
export function journalDays(rows: JournalRow[], now: Date): JournalDay[] {
  const today = DAY_KEY.format(now);
  const days: JournalDay[] = [];
  rows.forEach((row, i) => {
    const d = new Date(row.at);
    const day = DAY_KEY.format(d);
    let block = days[days.length - 1];
    if (!block || block.day !== day) {
      block = { day, label: dayLabel(d, day, today), lines: [] };
      days.push(block);
    }
    const time = TIME.format(d);
    block.lines.push({
      key: `${row.at}-${i}`,
      at: row.at,
      time,
      full: `${DAY_LONG_YEAR.format(d)} à ${time}`,
      text: auditLabel(row.action, row.detail ?? {}),
      target: journalTarget(row),
    });
  });
  return days;
}

// ---------------------------------------------------------------------------------------------
// La phrase de tête
// ---------------------------------------------------------------------------------------------
const FAMILY_WORDS: Record<AuditFamily, { one: string; many: string; none: string }> = {
  comptes: { one: "geste sur un compte", many: "gestes sur des comptes", none: "Aucun geste sur un compte" },
  travaux: { one: "travail rejoué", many: "travaux rejoués", none: "Aucun travail rejoué" },
  interrupteurs: { one: "geste sur un interrupteur", many: "gestes sur des interrupteurs", none: "Aucun geste sur un interrupteur" },
};

/**
 * Ce qu'on lit : `total` gestes reçus de la base, `shown` dans la vue. À la limite (`JOURNAL_LIMIT`), la
 * phrase dit que ce sont les derniers : rien ne laisse croire que le journal s'arrête là.
 */
export function journalReading(total: number, shown: number, view: JournalView): string {
  if (total === 0) {
    return "Aucun geste pour l’instant. Offrir un mois, suspendre un compte, rejouer un travail ou couper un interrupteur s’inscrit ici.";
  }
  const capped = total >= JOURNAL_LIMIT;
  if (view === "tous") {
    if (capped) return `Les ${JOURNAL_LIMIT} derniers gestes, du plus récent au plus ancien. Il y en a peut-être de plus anciens : ils ne s’affichent pas ici.`;
    return total === 1 ? "1 geste au journal." : `${total} gestes au journal, du plus récent au plus ancien.`;
  }
  const words = FAMILY_WORDS[view];
  if (shown === 0) return capped ? `${words.none} parmi les ${JOURNAL_LIMIT} derniers gestes.` : `${words.none} pour l’instant.`;
  const head = `${shown} ${shown === 1 ? words.one : words.many}`;
  return capped ? `${head}, parmi les ${JOURNAL_LIMIT} derniers gestes.` : `${head}.`;
}
