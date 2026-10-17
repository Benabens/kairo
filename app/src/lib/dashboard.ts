/**
 * Tableau de bord d'Aujourd'hui (refonte « Kravio », 17/10/2026) — fonctions PURES, testées seules :
 * séries par jour, chiffres des trois cartes, prochaines actions, fil d'activité, chemins SVG.
 * Rien n'est inventé : chaque chiffre vient d'une date réelle (candidature, activité, scan,
 * signal) ; quand une donnée manque, la carte le dit au lieu d'afficher une tendance.
 */
import { APPLICATION_STATUS_LABELS, isRelevant, KANBAN_ARCHIVED_STATUSES } from "./constants";
import { nextActionFor, URGENCY_ORDER, type NextAction } from "./timeline";
import type { Venue } from "./user";
import type { Activity, Application, ApplicationEvent, ApplicationStatus, Opportunity, ScrapeRun } from "./types";

const DAY_MS = 86_400_000;
const PARIS_DAY = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" });
const WEEKDAY = new Intl.DateTimeFormat("fr-FR", { weekday: "short", timeZone: "UTC" });
const TIME = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" });

/** Seuil des signaux « à regarder » : celui du filtre par défaut de l'Inbox (70+, décision du 13/10). */
export const DASH_SIGNAL_MIN = 70;
/** Longueur des séries : 14 jours (7 affichés + 7 de comparaison). */
export const SERIES_DAYS = 14;

/** Jour civil (Paris) d'un horodatage ou d'une date ISO. */
export function parisDay(iso: string): string {
  return iso.length === 10 ? iso : PARIS_DAY.format(new Date(iso));
}

/** Les `n` derniers jours (dates ISO), du plus ancien à `today` inclus. */
export function dayKeys(today: string, n: number = SERIES_DAYS): string[] {
  const end = Date.parse(`${today}T00:00:00Z`);
  return Array.from({ length: n }, (_, i) => new Date(end - (n - 1 - i) * DAY_MS).toISOString().slice(0, 10));
}

/** « Lun », « Mar »… d'une date ISO (la majuscule est à nous : Intl donne « lun. »). */
export function weekdayLabel(iso: string): string {
  const raw = WEEKDAY.format(new Date(`${iso}T12:00:00Z`)).replace(".", "");
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

export function timeLabel(iso: string): string {
  return TIME.format(new Date(iso));
}

/** Effectif par jour d'une liste d'horodatages, sur les jours donnés (hors fenêtre : ignoré). */
export function countPerDay(dates: Iterable<string | null | undefined>, days: string[]): number[] {
  const index = new Map(days.map((d, i) => [d, i]));
  const out = new Array<number>(days.length).fill(0);
  for (const d of dates) {
    if (!d) continue;
    const i = index.get(parisDay(d));
    if (i !== undefined) out[i] += 1;
  }
  return out;
}

/** Candidatures ENVOYÉES par jour (date `appliedAt`, statut qui a quitté la Wishlist). */
export function sentPerDay(applications: Application[], days: string[]): number[] {
  return countPerDay(
    applications.filter((a) => a.appliedAt && a.status !== "saved" && a.status !== "ignored").map((a) => a.appliedAt),
    days,
  );
}

/** Somme des 7 derniers jours contre les 7 précédents. `delta` est en effectif, jamais en % sur de petits nombres. */
export function weekDelta(series: number[]): { thisWeek: number; lastWeek: number; delta: number } {
  const n = series.length;
  const sum = (from: number, to: number) => series.slice(Math.max(0, from), Math.max(0, to)).reduce((s, v) => s + v, 0);
  const thisWeek = sum(n - 7, n);
  const lastWeek = sum(n - 14, n - 7);
  return { thisWeek, lastWeek, delta: thisWeek - lastWeek };
}

/** Statuts qui veulent dire « l'entreprise a répondu » (positivement ou non). */
export const ANSWERED: ApplicationStatus[] = ["replied", "interview", "offer", "rejected"];

/**
 * Taux de réponse : réponses reçues / candidatures envoyées. « Sans nouvelles » compte comme
 * envoyée sans réponse ; la Wishlist et l'ignoré ne comptent pas. `rate` null si rien d'envoyé.
 */
export function responseStats(applications: Application[]): { sent: number; answered: number; rate: number | null } {
  const sent = applications.filter((a) => a.appliedAt && a.status !== "saved" && a.status !== "ignored");
  const answered = sent.filter((a) => ANSWERED.includes(a.status));
  return { sent: sent.length, answered: answered.length, rate: sent.length ? Math.round((answered.length / sent.length) * 100) : null };
}

/** Réponses reçues par jour : la date du dernier échange des candidatures qui ont une réponse. */
export function answeredPerDay(applications: Application[], days: string[]): number[] {
  return countPerDay(applications.filter((a) => ANSWERED.includes(a.status)).map((a) => a.lastContactAt), days);
}

export interface DueAction {
  o: Opportunity;
  a: Application;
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
      const next = nextActionFor(a, events[a.id] ?? [], today, venue);
      return next ? { o, a, next } : null;
    })
    .filter((x): x is DueAction => x !== null)
    .sort((x, y) => URGENCY_ORDER[x.next.urgency] - URGENCY_ORDER[y.next.urgency] || (x.next.dueAt ?? "9").localeCompare(y.next.dueAt ?? "9"));
}

/** Actions en retard ou du jour : le compteur de la cloche. */
export function dueNowCount(actions: DueAction[]): number {
  return actions.filter((x) => x.next.urgency === "overdue" || x.next.urgency === "today").length;
}

/** « 2 j restants », « aujourd'hui », « en retard de 3 j » — pour une échéance en clair. */
export function remainingLabel(dueIso: string | null, today: string): { text: string; tone: "danger" | "warn" | "" } {
  if (!dueIso) return { text: "sans date", tone: "" };
  const d = Math.round((Date.parse(`${parisDay(dueIso)}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / DAY_MS);
  if (d < 0) return { text: `en retard de ${-d} j`, tone: "danger" };
  if (d === 0) return { text: "aujourd'hui", tone: "danger" };
  if (d === 1) return { text: "demain", tone: "warn" };
  return { text: `${d} j restants`, tone: d <= 3 ? "warn" : "" };
}

export type ActivityKind = "signal" | "reply" | "status" | "email" | "note" | "scan" | "offer";

export interface FeedItem {
  id: string;
  kind: ActivityKind;
  title: string;
  detail: string;
  /** ISO datetime (Paris pour l'heure affichée). */
  at: string;
  /** Ce que la ligne ouvre : une fiche d'offre, ou l'Inbox. */
  open: { type: "drawer"; id: string } | { type: "inbox" } | null;
}

/**
 * Fil d'activité : les journaux des candidatures (réponse, étape, mail, note), les scans, et
 * les signaux bien notés arrivés depuis le dernier passage. Du plus récent au plus ancien.
 */
export function activityFeed(input: {
  activities: Record<string, Activity[]>;
  applications: Record<string, Application>;
  opportunities: Record<string, Opportunity>;
  signals: Opportunity[];
  runs: ScrapeRun[];
  lastVisitAt: string;
}): FeedItem[] {
  const byApp = new Map(Object.values(input.applications).map((a) => [a.id, a]));
  const items: FeedItem[] = [];
  for (const list of Object.values(input.activities)) {
    for (const act of list) {
      const app = byApp.get(act.applicationId);
      const o = app ? input.opportunities[app.opportunityId] : undefined;
      if (!app || !o) continue;
      const kind: ActivityKind = act.type === "reply" ? "reply" : act.type === "email_sent" ? "email" : act.type === "note" ? "note" : app.status === "offer" && /offre/i.test(act.content) ? "offer" : "status";
      const title =
        kind === "reply" ? `Réponse de ${o.company}` :
        kind === "email" ? `Mail envoyé à ${o.company}` :
        kind === "note" ? `Note · ${o.company}` :
        kind === "offer" ? `Offre reçue · ${o.company}` :
        `${APPLICATION_STATUS_LABELS[app.status]} · ${o.company}`;
      items.push({ id: act.id, kind, title, detail: act.content.replace(/\s*(?:→|->).*$/, ""), at: act.createdAt, open: { type: "drawer", id: o.id } });
    }
  }
  for (const o of input.signals) {
    if (input.applications[o.id] || !isRelevant(o.score) || (o.score ?? 0) < DASH_SIGNAL_MIN || o.scrapedAt <= input.lastVisitAt) continue;
    items.push({ id: `sig-${o.id}`, kind: "signal", title: `Nouveau signal ${o.score} · ${o.company}`, detail: o.title, at: o.scrapedAt, open: { type: "drawer", id: o.id } });
  }
  for (const r of input.runs) {
    const detail = `${r.newCount} ${r.newCount > 1 ? "nouvelles offres" : "nouvelle offre"}${r.errors.length ? ` · ${r.errors.length} erreur${r.errors.length > 1 ? "s" : ""}` : ""}`;
    items.push({ id: `run-${r.id}`, kind: "scan", title: r.trigger === "manual" ? "Scan lancé à la main" : "Scan du matin", detail, at: r.startedAt, open: { type: "inbox" } });
  }
  return items.sort((x, y) => (x.at < y.at ? 1 : x.at > y.at ? -1 : 0));
}

export type FeedPeriod = "today" | "yesterday" | "week";
export const FEED_PERIODS: { id: FeedPeriod; label: string }[] = [
  { id: "today", label: "Aujourd'hui" },
  { id: "yesterday", label: "Hier" },
  { id: "week", label: "7 jours" },
];

export function filterFeed(items: FeedItem[], period: FeedPeriod, today: string): FeedItem[] {
  const yesterday = new Date(Date.parse(`${today}T00:00:00Z`) - DAY_MS).toISOString().slice(0, 10);
  const weekAgo = new Date(Date.parse(`${today}T00:00:00Z`) - 6 * DAY_MS).toISOString().slice(0, 10);
  return items.filter((it) => {
    const d = parisDay(it.at);
    if (period === "today") return d === today;
    if (period === "yesterday") return d === yesterday;
    return d >= weekAgo && d <= today;
  });
}

/** Texte cherché dans le titre et le détail (sans accents ni casse). */
export function matchesFeed(it: FeedItem, query: string): boolean {
  const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const q = fold(query.trim());
  return q === "" || fold(`${it.title} ${it.detail}`).includes(q);
}

/** Candidature vivante du tableau : tout ce qui est sur le tableau du Pipeline. */
export function isLive(a: Application): boolean {
  return !KANBAN_ARCHIVED_STATUSES.includes(a.status);
}

/** Chemin SVG d'une courbe (ligne brisée), dans une boîte `w × h`, marge verticale `pad`. */
export function sparkPath(values: number[], w: number, h: number, pad = 2): string {
  if (values.length === 0) return "";
  const max = Math.max(1, ...values);
  const n = values.length;
  const x = (i: number) => (n === 1 ? w / 2 : (i / (n - 1)) * w);
  const y = (v: number) => h - pad - (v / max) * (h - 2 * pad);
  return values.map((v, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(" ");
}

/** Le même chemin refermé sur la ligne de base (pour l'aplat sous la courbe). */
export function sparkArea(values: number[], w: number, h: number, pad = 2): string {
  const line = sparkPath(values, w, h, pad);
  return line ? `${line} L${w} ${h} L0 ${h} Z` : "";
}
