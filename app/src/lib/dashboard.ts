/**
 * Aujourd'hui (refonte « Kravio », choix de Ben du 17/10/2026) — fonctions PURES, testées seules :
 * meilleures offres, échéances courtes, « Où j'en suis », agenda de la semaine, prochaines actions.
 * Pas de chiffre décoratif : chaque ligne vient d'une date réelle et mène à une fiche.
 */
import { compareByScore, isRelevant, KANBAN_ARCHIVED_STATUSES } from "./constants";
import { currentStepOf, nextActionFor, STEP_LABELS, URGENCY_ORDER, type NextAction, type Step } from "./timeline";
import type { Venue } from "./user";
import type { Application, ApplicationEvent, ApplicationStatus, Opportunity } from "./types";

const DAY_MS = 86_400_000;
const PARIS_DAY = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" });
const PARIS_TIME = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" });
const WEEKDAY = new Intl.DateTimeFormat("fr-FR", { weekday: "short", timeZone: "UTC" });
const DAY_MONTH = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", timeZone: "UTC" });

/** Horizon des échéances courtes (jours), le même que la tranche lue au serveur (`TODAY_HORIZON_DAYS`). */
export const DEADLINE_HORIZON = 12;
/** Combien de meilleures offres on montre (5 : la carte garde la hauteur de son contenu, retour de Ben du 28/10). */
export const BEST_SHOWN = 5;

/** Jour civil (Paris) d'un horodatage ; une date ISO seule est gardée telle quelle. */
export function parisDay(iso: string): string {
  return iso.length === 10 ? iso : PARIS_DAY.format(new Date(iso));
}

export function addDays(day: string, n: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
}

/** Jours de `from` à `to` (négatif si `to` est avant). */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${parisDay(to)}T00:00:00Z`) - Date.parse(`${parisDay(from)}T00:00:00Z`)) / DAY_MS);
}

/** Les `n` jours qui commencent aujourd'hui. */
export function nextDays(today: string, n: number): string[] {
  return Array.from({ length: n }, (_, i) => addDays(today, i));
}

/** « Lun », « Mar »… (Intl donne « lun. » : la majuscule et le point sont à nous). */
export function weekdayLabel(day: string): string {
  const raw = WEEKDAY.format(new Date(`${day}T12:00:00Z`)).replace(".", "");
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

/** « Aujourd'hui », « Demain », sinon « Mer. 15 juil. ». */
export function dayLabel(day: string, today: string): string {
  const d = daysBetween(today, day);
  if (d === 0) return "Aujourd'hui";
  if (d === 1) return "Demain";
  return `${weekdayLabel(day)}. ${DAY_MONTH.format(new Date(`${day}T12:00:00Z`))}`;
}

/** Heure (Paris) d'un horodatage, ou null quand il n'en porte pas (minuit pile, date seule). */
export function timeOf(iso: string): string | null {
  if (iso.length === 10) return null;
  const t = PARIS_TIME.format(new Date(iso));
  return t === "00:00" ? null : t;
}

/** « 2 j restants », « aujourd'hui », « en retard de 3 j » — une échéance en clair, et son ton. */
export function remainingLabel(dueIso: string | null, today: string): { text: string; tone: "danger" | "warn" | "" } {
  if (!dueIso) return { text: "sans date", tone: "" };
  const d = daysBetween(today, dueIso);
  if (d < 0) return { text: `en retard de ${-d} j`, tone: "danger" };
  if (d === 0) return { text: "aujourd'hui", tone: "danger" };
  if (d === 1) return { text: "demain", tone: "warn" };
  return { text: `${d} j restants`, tone: d <= 3 ? "warn" : "" };
}

/* ------------------------------------------------------------------ */
/* Meilleures offres                                                   */
/* ------------------------------------------------------------------ */

/** Les signaux les mieux notés que la personne n'a pas encore triés (ni Wishlist, ni ignorés). */
export function bestOffers(pool: Opportunity[], applications: Record<string, Application>, n: number = BEST_SHOWN): Opportunity[] {
  return pool
    .filter((o) => !applications[o.id] && isRelevant(o.score))
    .sort(compareByScore)
    .slice(0, n);
}

/* ------------------------------------------------------------------ */
/* Échéances courtes                                                   */
/* ------------------------------------------------------------------ */

export interface DeadlineItem {
  o: Opportunity;
  /** La candidature suivie, s'il y en a une. */
  app: Application | null;
  /** Le jour de l'échéance (date ISO). */
  day: string;
  /** Date limite de candidature, début d'un événement, ou fin d'un événement en cours. */
  what: "candidature" | "debut" | "en_cours";
  /** Jours restants (≥ 0). */
  days: number;
}

/**
 * Ce qui tombe dans les `horizon` prochains jours. Deux sémantiques, jamais déduites l'une de
 * l'autre : la date limite de CANDIDATURE (qui ne compte plus une fois la candidature envoyée) et
 * la fenêtre d'un ÉVÉNEMENT (hackathon, conférence). Une candidature morte (refus, sans nouvelles,
 * ignorée) ne remonte plus ; hors suivi, seules les offres pertinentes. Rien n'est inventé : sans
 * date, rien.
 */
export function shortDeadlines(pool: Opportunity[], applications: Record<string, Application>, today: string, horizon: number = DEADLINE_HORIZON): DeadlineItem[] {
  const seen = new Set<string>();
  const out: DeadlineItem[] = [];
  for (const o of pool) {
    if (seen.has(o.id)) continue;
    seen.add(o.id);
    const app = applications[o.id] ?? null;
    if (app ? KANBAN_ARCHIVED_STATUSES.includes(app.status) : !isRelevant(o.score)) continue;
    const within = (day: string) => {
      const d = daysBetween(today, day);
      return d >= 0 && d <= horizon ? d : null;
    };
    // La date limite de candidature ne compte que tant qu'on n'a pas postulé.
    if (o.deadline && (!app || app.status === "saved")) {
      const d = within(o.deadline);
      if (d !== null) {
        out.push({ o, app, day: parisDay(o.deadline), what: "candidature", days: d });
        continue;
      }
    }
    if (o.startsAt) {
      const start = daysBetween(today, o.startsAt);
      const end = o.endsAt ? daysBetween(today, o.endsAt) : start;
      if (start >= 0 && start <= horizon) out.push({ o, app, day: parisDay(o.startsAt), what: "debut", days: start });
      else if (start < 0 && end >= 0 && end <= horizon) out.push({ o, app, day: parisDay(o.endsAt ?? o.startsAt), what: "en_cours", days: end });
    }
  }
  return out.sort((a, b) => a.days - b.days || Number(a.what !== "candidature") - Number(b.what !== "candidature") || compareByScore(a.o, b.o));
}

/* ------------------------------------------------------------------ */
/* Où j'en suis                                                        */
/* ------------------------------------------------------------------ */

/** Oui (entretien, offre), non (refus, sans nouvelles), en cours (envoyée, relancée, réponse reçue). */
export type Outcome = "yes" | "no" | "pending";

export const OUTCOME_OF: Partial<Record<ApplicationStatus, Outcome>> = {
  applied: "pending",
  followed_up: "pending",
  replied: "pending",
  interview: "yes",
  offer: "yes",
  rejected: "no",
  ghosted: "no",
};

export interface ProgressItem {
  o: Opportunity;
  a: Application;
  outcome: Outcome;
  /** L'étape en clair (« Entretien technique », « Refus », « Réponse reçue »…). */
  label: string;
  /** Quand c'est arrivé : la dernière étape notée, le dernier échange, sinon l'envoi. */
  at: string;
}

/**
 * Quand une étape est arrivée, pour « Où j'en suis » : le jour où elle a eu lieu, jamais celui où
 * elle a été écrite (bug du 02/11 : « Test en ligne passé · aujourd'hui » pour un test du 29/10,
 * étape posée par la règle à l'ouverture de la fiche ; refus du 24/10 retrouvés le 02/11 par le
 * rejeu du Courrier). Une étape datée dans le futur (entretien prévu) compte à sa date de saisie.
 */
function eventStamp(e: ApplicationEvent): string {
  return Date.parse(e.occurredAt) <= Date.parse(e.createdAt) ? e.occurredAt : e.createdAt;
}

/**
 * Le suivi des candidatures ENVOYÉES, les dernières nouvelles d'abord. La Wishlist n'y est pas
 * (rien n'est parti) ; chaque étape compte à sa date réelle (`eventStamp`).
 */
export function progressFeed(applications: Record<string, Application>, events: Record<string, ApplicationEvent[]>, opportunities: Record<string, Opportunity>): ProgressItem[] {
  const out: ProgressItem[] = [];
  for (const a of Object.values(applications)) {
    const outcome = OUTCOME_OF[a.status];
    const o = opportunities[a.opportunityId];
    if (!outcome || !o) continue;
    const evs = events[a.id] ?? [];
    const step: Step = currentStepOf(a, evs);
    const stamps = [a.appliedAt, a.lastContactAt, ...evs.map(eventStamp)].filter((x): x is string => !!x);
    if (stamps.length === 0) continue;
    const at = stamps.reduce((m, s) => (parisDay(s) > parisDay(m) || (parisDay(s) === parisDay(m) && s > m) ? s : m));
    out.push({ o, a, outcome, label: STEP_LABELS[step], at });
  }
  return out.sort((x, y) => (parisDay(y.at) === parisDay(x.at) ? y.at.localeCompare(x.at) : parisDay(y.at).localeCompare(parisDay(x.at))));
}

export function outcomeCounts(items: ProgressItem[]): Record<Outcome, number> {
  const c: Record<Outcome, number> = { yes: 0, no: 0, pending: 0 };
  for (const it of items) c[it.outcome] += 1;
  return c;
}

/* ------------------------------------------------------------------ */
/* Prochaines actions (la source des tâches « auto »)                  */
/* ------------------------------------------------------------------ */

export interface DueAction {
  o: Opportunity;
  a: Application;
  step: Step;
  next: NextAction;
}

/** La prochaine action de chaque candidature vivante, de la plus urgente à la moins. */
export function dueActions(
  applications: Record<string, Application>,
  events: Record<string, ApplicationEvent[]>,
  opportunities: Record<string, Opportunity>,
  today: string,
  venue: Venue,
): DueAction[] {
  return Object.values(applications)
    .map((a) => {
      const o = opportunities[a.opportunityId];
      if (!o) return null;
      const evs = events[a.id] ?? [];
      const next = nextActionFor(a, evs, today, venue);
      return next ? { o, a, step: currentStepOf(a, evs), next } : null;
    })
    .filter((x): x is DueAction => x !== null)
    .sort((x, y) => URGENCY_ORDER[x.next.urgency] - URGENCY_ORDER[y.next.urgency] || (x.next.dueAt ?? "9").localeCompare(y.next.dueAt ?? "9"));
}

/* ------------------------------------------------------------------ */
/* Agenda                                                              */
/* ------------------------------------------------------------------ */

export type AgendaKind = "interview" | "test" | "deadline" | "event" | "reminder";

export interface AgendaItem {
  id: string;
  day: string;
  kind: AgendaKind;
  /** « Entretien technique », « Date limite », « Anniversaire de Paul »… */
  title: string;
  /** L'entreprise (ou le détail du rappel). */
  detail: string;
  /** Heure (Paris) quand elle est connue. */
  time: string | null;
  /** Une échéance (160) s'ouvre sur la fiche de sa candidature, sinon sur la page Échéances ; un levier (185), sur sa page ; un rappel de préparation, sur son plan. */
  open: { type: "offer"; id: string } | { type: "contact"; id: string } | { type: "echeance"; id: string; offer: string | null } | { type: "levier"; id: string } | { type: "page"; href: string };
}

/** Le rappel du Réseau tel que l'agenda le lit (sous-ensemble de `ReminderItem`). */
export interface AgendaReminder {
  id: string;
  personId: string;
  title: string;
  detail: string;
  dueDate: string;
}

/** L'agenda rangé par jour, dans l'ordre (les jours sans rien n'y sont pas). */
export function groupByDay(items: AgendaItem[]): { day: string; items: AgendaItem[] }[] {
  const groups = new Map<string, AgendaItem[]>();
  for (const it of items) groups.set(it.day, [...(groups.get(it.day) ?? []), it]);
  return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([day, list]) => ({ day, items: list }));
}
