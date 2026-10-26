/**
 * L'agenda des échéances — module pur, lu à l'identique par la page Échéances et par Aujourd'hui
 * (docs/adr/0001) : les échéances du compte, les dates limites du catalogue, les rappels du
 * Réseau et la prochaine échéance des leviers ouverts (185), rangés dans le temps ; les seaux (en retard, aujourd'hui, demain, cette semaine, plus
 * tard, sans date) ; la liste à puces pour un agent IA et le fichier .ics pour un calendrier.
 */
import { addDays, daysBetween, type AgendaItem, type AgendaKind, type AgendaReminder, type DeadlineItem } from "../dashboard";
import { KIND_LABEL, type Echeance, type EcheanceKind, type Timing } from "./echeance";
import { KIND_LABEL as LEVIER_KIND_LABEL, isOpen, type Levier } from "../leviers/levier";
import { DEFAULT_TIME_ZONE, type Precision } from "./when";

export interface AgendaEntry {
  /** `e-<échéance>`, `dl-<offre>`, `rm-<rappel>`, `lv-<levier>`. */
  id: string;
  origin: "echeance" | "catalogue" | "reseau" | "levier";
  kind: EcheanceKind;
  /** « Entretien », « Test en ligne », « Date limite », « Début », « Relance »… */
  label: string;
  title: string;
  company: string | null;
  /** Le jour où la ligne se range : le jour prévu s'il y en a un (à venir), sinon l'échéance. */
  day: string | null;
  dueDay: string | null;
  /** L'heure locale de l'échéance (« 13:00 »), ou null. */
  time: string | null;
  timing: Timing;
  precision: Precision;
  durationMin: number | null;
  platform: string | null;
  language: string | null;
  link: string | null;
  note: string | null;
  /** Rangée au jour prévu, pas à sa date limite. */
  planned: boolean;
  done: boolean;
  open: { type: "offer"; id: string } | { type: "contact"; id: string } | { type: "levier"; id: string } | null;
  echeance: Echeance | null;
}

const KIND_ORDER: Record<EcheanceKind, number> = { interview: 0, test: 1, candidature: 2, relance: 3, autre: 4 };

function localTime(iso: string, tz: string): string {
  return new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: tz }).format(new Date(iso));
}

export function agendaEntries(input: {
  echeances: Echeance[];
  deadlines: DeadlineItem[];
  reminders: AgendaReminder[];
  /** Les leviers du compte : seule la prochaine échéance d'un levier pas commencé ou en cours compte. */
  leviers?: readonly Levier[];
  today: string;
  timeZone?: string;
  /** La fiche d'une candidature rattachée (identifiant de l'offre), quand elle est connue. */
  offerOf?: (applicationId: string) => string | null;
}): AgendaEntry[] {
  const tz = input.timeZone ?? DEFAULT_TIME_ZONE;
  const out: AgendaEntry[] = [];
  for (const e of input.echeances) {
    const done = e.doneAt !== null;
    const planned = !done && !!e.planDay && e.planDay >= input.today && (!e.dueDay || e.planDay <= e.dueDay) && e.planDay !== e.dueDay;
    const offer = e.applicationId ? (input.offerOf?.(e.applicationId) ?? null) : null;
    out.push({
      id: `e-${e.id}`,
      origin: "echeance",
      kind: e.kind,
      label: KIND_LABEL[e.kind],
      title: e.title,
      company: e.company,
      day: planned ? e.planDay : e.dueDay,
      dueDay: e.dueDay,
      time: e.dueAt ? localTime(e.dueAt, tz) : null,
      timing: e.timing,
      precision: e.precision,
      durationMin: e.durationMin,
      platform: e.platform,
      language: e.language,
      link: e.link,
      note: e.note,
      planned,
      done,
      open: offer ? { type: "offer", id: offer } : null,
      echeance: e,
    });
  }
  for (const d of input.deadlines) {
    const label = d.what === "candidature" ? "Date limite" : d.what === "debut" ? "Début" : "Fin";
    out.push({
      id: `dl-${d.o.id}`,
      origin: "catalogue",
      kind: d.what === "candidature" ? "candidature" : "autre",
      label,
      title: d.o.title,
      company: d.o.company,
      day: d.day,
      dueDay: d.day,
      time: null,
      timing: "before",
      precision: "day",
      durationMin: null,
      platform: null,
      language: null,
      link: null,
      note: null,
      planned: false,
      done: false,
      open: { type: "offer", id: d.o.id },
      echeance: null,
    });
  }
  for (const r of input.reminders) {
    const day = r.dueDate.slice(0, 10);
    out.push({
      id: `rm-${r.id}`,
      origin: "reseau",
      kind: "relance",
      label: KIND_LABEL.relance,
      title: r.title,
      company: r.detail || null,
      day,
      dueDay: day,
      time: null,
      timing: "at",
      precision: "day",
      durationMin: null,
      platform: null,
      language: null,
      link: null,
      note: null,
      planned: false,
      done: false,
      open: { type: "contact", id: r.personId },
      echeance: null,
    });
  }
  for (const l of input.leviers ?? []) {
    if (!isOpen(l) || !l.nextDay) continue;
    // « Rendre le round 2 — IMC Prosperity » : ce qu'il y a à faire, puis le levier.
    const what = l.nextWhat?.trim() || null;
    out.push({
      id: `lv-${l.id}`,
      origin: "levier",
      kind: "autre",
      label: LEVIER_KIND_LABEL[l.kind],
      title: what ?? l.title,
      company: what ? l.title : null,
      day: l.nextDay,
      dueDay: l.nextDay,
      time: null,
      timing: "before",
      precision: "day",
      durationMin: null,
      platform: null,
      language: null,
      link: l.link,
      note: null,
      planned: false,
      done: false,
      open: { type: "levier", id: l.id },
      echeance: null,
    });
  }
  return out.sort(compareEntries);
}

export function compareEntries(a: AgendaEntry, b: AgendaEntry): number {
  if (a.day !== b.day) return a.day === null ? 1 : b.day === null ? -1 : a.day.localeCompare(b.day);
  const ta = a.planned ? null : a.time;
  const tb = b.planned ? null : b.time;
  if (ta !== tb) return ta === null ? 1 : tb === null ? -1 : ta.localeCompare(tb);
  return KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || a.title.localeCompare(b.title, "fr");
}

/* ------------------------------------------------------------------ */
/* Seaux                                                               */
/* ------------------------------------------------------------------ */

export type BucketKey = "retard" | "aujourdhui" | "demain" | "semaine" | "plus_tard" | "sans_date";

export const BUCKET_LABEL: Record<BucketKey, string> = {
  retard: "En retard",
  aujourdhui: "Aujourd'hui",
  demain: "Demain",
  semaine: "Cette semaine",
  plus_tard: "Plus tard",
  sans_date: "Sans date",
};

/** Jours de `today` à `day` (négatif si `day` est passé). */
export const daysFrom = daysBetween;

/** « Cette semaine » : jusqu'au dimanche de la semaine en cours (semaine du lundi au dimanche). */
export function bucketOf(entry: AgendaEntry, today: string): BucketKey {
  if (!entry.day) return "sans_date";
  const d = daysFrom(today, entry.day);
  if (d < 0) return "retard";
  if (d === 0) return "aujourdhui";
  if (d === 1) return "demain";
  const toSunday = (7 - new Date(`${today}T12:00:00Z`).getUTCDay()) % 7;
  return d <= toSunday ? "semaine" : "plus_tard";
}

/** Les échéances ouvertes, par seau, dans l'ordre ; un seau vide n'y est pas. */
export function bucketsOf(entries: AgendaEntry[], today: string): { key: BucketKey; label: string; entries: AgendaEntry[] }[] {
  const order: BucketKey[] = ["retard", "aujourdhui", "demain", "semaine", "plus_tard", "sans_date"];
  const open = entries.filter((x) => !x.done);
  return order
    .map((key) => ({ key, label: BUCKET_LABEL[key], entries: open.filter((x) => bucketOf(x, today) === key) }))
    .filter((b) => b.entries.length > 0);
}

/* ------------------------------------------------------------------ */
/* Aujourd'hui                                                         */
/* ------------------------------------------------------------------ */

/** Le bloc Échéances d'Aujourd'hui : ouvertes et datées d'ici `horizon` jours, retard compris. */
export function dueSoon(entries: AgendaEntry[], today: string, horizon: number): AgendaEntry[] {
  return entries.filter((x) => !x.done && x.day !== null && daysFrom(today, x.day) <= horizon);
}

const AGENDA_KIND: Record<EcheanceKind, AgendaKind> = { interview: "interview", test: "test", candidature: "deadline", relance: "reminder", autre: "event" };

/** L'agenda d'Aujourd'hui (semaine, liste) : les `days` jours qui commencent aujourd'hui. */
export function todayAgenda(entries: AgendaEntry[], today: string, days: number): AgendaItem[] {
  return entries
    .filter((x) => !x.done && x.day !== null && daysFrom(today, x.day) >= 0 && daysFrom(today, x.day) < days)
    .map((x) => ({
      id: x.id,
      day: x.day!,
      kind: AGENDA_KIND[x.kind],
      title: x.title,
      detail: x.company ?? "",
      time: x.planned ? null : x.time,
      open:
        x.origin === "reseau" && x.open?.type === "contact"
          ? x.open
          : x.origin === "catalogue" && x.open?.type === "offer"
            ? x.open
            : x.origin === "levier" && x.open?.type === "levier"
              ? x.open
              : { type: "echeance" as const, id: x.echeance?.id ?? x.id, offer: x.open?.type === "offer" ? x.open.id : null },
    }));
}

/* ------------------------------------------------------------------ */
/* En clair                                                            */
/* ------------------------------------------------------------------ */

const LONG_DAY = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const LONG_DATE = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/** « mardi 20 octobre ». */
export function longDay(day: string): string {
  return LONG_DAY.format(new Date(`${day}T12:00:00Z`));
}
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function endTime(time: string, minutes: number): string {
  const [h, m] = time.split(":").map(Number);
  const t = (h * 60 + m + minutes) % (24 * 60);
  return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
}

/** Le moment court d'une ligne (colonne de la page, bloc d'Aujourd'hui) : « 13:00 », « avant 23:59 »,
 * « ~11:50 », « ~ » (jour approximatif), « à faire » (rangée au jour prévu), ou rien. */
export function shortWhen(x: AgendaEntry): string | null {
  if (x.planned) return "à faire";
  if (!x.time) return x.precision === "approx" ? "~" : null;
  const t = x.precision === "approx" ? `~${x.time}` : x.time;
  return x.timing === "before" ? `avant ${t}` : t;
}

/** Le moment d'une ligne, rangée à son jour : « 13:00–13:30 », « avant 23:59 », « à faire ce jour »… */
export function whenText(x: AgendaEntry): string | null {
  if (x.planned) return "à faire ce jour";
  if (x.precision === "approx" && !x.time) return "vers ce jour (approximatif)";
  if (!x.time) return null;
  const t = x.precision === "approx" ? `~${x.time}` : x.time;
  if (x.timing === "before") return `avant ${t}${x.precision === "approx" ? " (approximatif)" : ""}`;
  return x.durationMin && x.precision !== "approx" ? `${x.time}–${endTime(x.time, x.durationMin)}` : t;
}

/** « date limite jeudi 22 octobre vers 11:50 (approximatif) » : pour une ligne rangée au jour prévu. */
function dueText(x: AgendaEntry): string | null {
  if (!x.planned || !x.dueDay) return null;
  const approx = x.precision === "approx";
  const at = x.time ? ` ${approx ? "vers" : "à"} ${x.time}` : "";
  return `date limite ${longDay(x.dueDay)}${at}${approx ? " (approximatif)" : ""}`;
}

function line(x: AgendaEntry, prefix: string | null): string {
  const what = `${x.label} : ${x.title}${x.company ? ` — ${x.company}` : ""}`;
  const parts = [
    prefix,
    what,
    x.durationMin ? `${x.durationMin} min` : null,
    x.platform,
    x.language,
    dueText(x),
    x.note,
    x.link,
  ].filter((p): p is string => !!p);
  return `- ${parts.join(" · ")}`;
}

/** La liste à puces Markdown à coller à un agent IA : par jour, heure, quoi, durée, contrainte, lien. */
export function toMarkdown(entries: AgendaEntry[], today: string, timeZone: string = DEFAULT_TIME_ZONE): string {
  const out = [`# Échéances au ${LONG_DATE.format(new Date(`${today}T12:00:00Z`))} (heure de ${timeZone})`, ""];
  const open = entries.filter((x) => !x.done);
  const late = open.filter((x) => x.day && x.day < today);
  if (late.length) {
    out.push("## En retard", ...late.map((x) => line(x, longDay(x.day!))), "");
  }
  const days = [...new Set(open.filter((x) => x.day && x.day >= today).map((x) => x.day!))].sort();
  for (const day of days) {
    const d = daysFrom(today, day);
    const tag = d === 0 ? " (aujourd'hui)" : d === 1 ? " (demain)" : "";
    out.push(`## ${cap(longDay(day))}${tag}`, ...open.filter((x) => x.day === day).map((x) => line(x, whenText(x))), "");
  }
  const undated = open.filter((x) => !x.day);
  if (undated.length) out.push("## Sans date", ...undated.map((x) => line(x, null)), "");
  return out.join("\n");
}

/* ------------------------------------------------------------------ */
/* .ics (RFC 5545)                                                     */
/* ------------------------------------------------------------------ */

function icsText(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

/** Une ligne de contenu repliée à 75 octets (les suites commencent par une espace). */
function foldIcsLine(lineText: string): string {
  const enc = new TextEncoder();
  const parts: string[] = [];
  let current = "";
  let bytes = 0;
  for (const ch of lineText) {
    const n = enc.encode(ch).length;
    const limit = parts.length === 0 ? 75 : 74;
    if (bytes + n > limit) {
      parts.push(current);
      current = "";
      bytes = 0;
    }
    current += ch;
    bytes += n;
  }
  parts.push(current);
  return parts.join("\r\n ");
}

const basic = (iso: string) => iso.replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const dateBasic = (day: string) => day.replace(/-/g, "");
const nextDay = (day: string) => addDays(day, 1);

/**
 * Le fichier .ics des échéances ouvertes et datées (les rappels du Réseau restent dans le Réseau).
 * Heure dite : à l'instant exact (UTC) ; jour seul ou approximatif : toute la journée. Un
 * rendez-vous dure sa durée (30 min sinon) ; une chose à rendre est marquée à sa date limite.
 */
export function toIcs(entries: AgendaEntry[], stamp: string): string {
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Kairo//Echeances//FR", "CALSCALE:GREGORIAN", "METHOD:PUBLISH"];
  for (const x of entries) {
    if (x.done || !x.dueDay || x.origin === "reseau") continue;
    const at = x.echeance?.dueAt ?? null;
    const approx = x.precision === "approx";
    const who = `${x.title}${x.company ? ` — ${x.company}` : ""}`;
    const summary =
      (x.origin === "catalogue"
        ? `${x.kind === "candidature" ? "Date limite de candidature" : x.label} : `
        : x.origin === "levier"
          ? `${x.label} : `
          : x.timing === "before"
            ? "À rendre : "
            : "") +
      who +
      (approx ? (at ? " (heure approximative)" : " (date approximative)") : "");
    const description = [
      x.note,
      x.durationMin ? `${x.durationMin} min` : null,
      x.platform,
      x.language,
      x.planned && x.day ? `prévu le ${longDay(x.day)}` : null,
    ].filter((p): p is string => !!p);
    lines.push("BEGIN:VEVENT", `UID:${x.id}@kairocareer.app`, `DTSTAMP:${stamp}`);
    if (at) {
      const minutes = x.timing === "at" ? (x.durationMin ?? 30) : 15;
      lines.push(`DTSTART:${basic(new Date(at).toISOString())}`, `DTEND:${basic(new Date(Date.parse(at) + minutes * 60_000).toISOString())}`);
    } else {
      lines.push(`DTSTART;VALUE=DATE:${dateBasic(x.dueDay)}`, `DTEND;VALUE=DATE:${dateBasic(nextDay(x.dueDay))}`);
    }
    lines.push(`SUMMARY:${icsText(summary)}`);
    if (description.length) lines.push(`DESCRIPTION:${icsText(description.join(" · "))}`);
    if (x.link) lines.push(`URL:${x.link}`);
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.map(foldIcsLine).join("\r\n") + "\r\n";
}
