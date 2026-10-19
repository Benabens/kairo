/**
 * Le « quand » d'une échéance, lu par le CODE — jamais par un modèle (règle du dépôt : jamais
 * de date inventée). Le modèle ne fait que citer les mots du bilan (« Mardi 20/10 », « ~11h50 »,
 * « 80 min ») ; ce module les lit, dans le fuseau du compte, à partir de la date du jour.
 * Ce qu'il ne sait pas lire, il le dit (`issues`) et la date reste vide ; une date floue
 * (« ~ ») reste approximative et le dit.
 */

export type Precision = "time" | "day" | "approx" | "none";

export interface When {
  precision: Precision;
  /** Le jour (AAAA-MM-JJ) dans le fuseau du compte, ou null. */
  day: string | null;
  /** L'heure locale (« 13:00 »), ou null. */
  time: string | null;
  /** L'instant (ISO, UTC) quand l'heure est dite, ou null. */
  at: string | null;
  durationMin: number | null;
  /** Ce qui n'a pas pu être lu, ou ne tient pas ensemble : à vérifier par la personne. */
  issues: string[];
}

/** Ce que le modèle a cité, mot pour mot. */
export interface WhenQuotes {
  date?: string | null;
  time?: string | null;
  duration?: string | null;
}

/* ------------------------------------------------------------------ */
/* Fuseau                                                              */
/* ------------------------------------------------------------------ */

export const DEFAULT_TIME_ZONE = "Europe/Zurich";

function partsIn(ms: number, tz: string): Record<string, number> {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const out: Record<string, number> = {};
  for (const p of fmt.formatToParts(new Date(ms))) if (p.type !== "literal") out[p.type] = Number(p.value);
  return out;
}

/** Décalage du fuseau (ms) à cet instant : heure locale − UTC. */
function offsetMs(ms: number, tz: string): number {
  const p = partsIn(ms, tz);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000;
}

/** L'instant (ISO, UTC) d'une heure locale d'un jour, dans ce fuseau (heure d'été comprise). */
export function zonedInstant(day: string, time: string, tz: string): string {
  const [y, m, d] = day.split("-").map(Number);
  const [hh, mm] = time.split(":").map(Number);
  const wall = Date.UTC(y, m - 1, d, hh, mm);
  let utc = wall - offsetMs(wall, tz);
  const again = wall - offsetMs(utc, tz);
  if (again !== utc) utc = again;
  return new Date(utc).toISOString();
}

/** Aujourd'hui (AAAA-MM-JJ) dans ce fuseau. */
export function todayIn(tz: string, now: Date = new Date()): string {
  const p = partsIn(now.getTime(), tz);
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

/* ------------------------------------------------------------------ */
/* Lecture                                                             */
/* ------------------------------------------------------------------ */

const pad = (n: number) => String(n).padStart(2, "0");

/** Minuscules sans accents, tirets et espaces ramenés à une forme. */
function fold(s: string): string {
  return s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[‐-―−]/g, "-")
    .replace(/[  ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

interface TimeRead {
  time: string;
  durationMin: number | null;
  approx: boolean;
}

const HOUR = String.raw`(\d{1,2})\s*(?:h|:)\s*(\d{2})?`;

/** « 13h00–13h30 », « 13h », « 13:00 », « ~11h50 », « avant minuit », « midi ». */
function readTime(raw: string): TimeRead | null {
  const s = fold(raw);
  const approx = /~|\bvers\b|\benviron\b|\bapprox/.test(s);
  if (/\bminuit\b/.test(s)) return { time: "23:59", durationMin: null, approx };
  if (/\bmidi\b/.test(s)) return { time: "12:00", durationMin: null, approx };
  const range = new RegExp(`${HOUR}\\s*(?:-|a|à|jusqu'a)\\s*${HOUR}`).exec(s);
  const one = range ?? new RegExp(HOUR).exec(s);
  if (!one) return null;
  const h = Number(one[1]);
  const m = Number(one[2] ?? 0);
  if (h > 23 || m > 59) return null;
  let durationMin: number | null = null;
  if (range) {
    const h2 = Number(range[3]);
    const m2 = Number(range[4] ?? 0);
    const diff = h2 * 60 + m2 - (h * 60 + m);
    if (h2 <= 23 && m2 <= 59 && diff > 0) durationMin = diff;
  }
  return { time: `${pad(h)}:${pad(m)}`, durationMin, approx };
}

/** « 80 min », « 1h30 », « 2 h », « 90 minutes ». */
export function readDuration(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const s = fold(raw);
  const bounded = (n: number) => (n >= 1 && n <= 1440 ? n : null);
  const hm = /(\d{1,2})\s*h\s*(\d{2})?/.exec(s);
  if (hm) return bounded(Number(hm[1]) * 60 + Number(hm[2] ?? 0));
  const min = /(\d{1,4})\s*(?:min|mn|minutes?)\b/.exec(s);
  return min ? bounded(Number(min[1])) : null;
}

/* ------------------------------------------------------------------ */
/* Le jour                                                             */
/* ------------------------------------------------------------------ */

const WEEKDAYS: [RegExp, number][] = [
  [/\bdim(?:anche|\.)?\b/, 0],
  [/\blun(?:di|\.)?\b/, 1],
  [/\bmar(?:di|\.)?\b/, 2],
  [/\bmer(?:credi|\.)?\b/, 3],
  [/\bjeu(?:di|\.)?\b/, 4],
  [/\bven(?:dredi|\.)?\b/, 5],
  [/\bsam(?:edi|\.)?\b/, 6],
];
const WEEKDAY_NAMES = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
const MONTHS: [RegExp, number][] = [
  [/\bjanv(?:ier|\.)?\b/, 1],
  [/\bfevr?(?:ier|\.)?\b/, 2],
  [/\bmars\b/, 3],
  [/\bavr(?:il|\.)?\b/, 4],
  [/\bmai\b/, 5],
  [/\bjuin\b/, 6],
  [/\bjuil(?:let|\.)?\b/, 7],
  [/\baout\b/, 8],
  [/\bsept?(?:embre|\.)?\b/, 9],
  [/\boct(?:obre|\.)?\b/, 10],
  [/\bnov(?:embre|\.)?\b/, 11],
  [/\bdec(?:embre|\.)?\b/, 12],
];

const DAY_MS = 86_400_000;
const dayMs = (day: string) => Date.parse(`${day}T00:00:00Z`);
const isoOf = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
const weekdayOf = (day: string) => new Date(dayMs(day)).getUTCDay();
const addDays = (day: string, n: number) => new Date(dayMs(day) + n * DAY_MS).toISOString().slice(0, 10);

function validDate(y: number, m: number, d: number): boolean {
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

/** L'année qui met ce jour le plus près d'aujourd'hui (un bilan parle des mois qui entourent). */
function nearestYear(m: number, d: number, today: string): number | null {
  const y = Number(today.slice(0, 4));
  const options = [y - 1, y, y + 1].filter((yy) => validDate(yy, m, d));
  if (options.length === 0) return null;
  return options.reduce((best, yy) =>
    Math.abs(dayMs(isoOf(yy, m, d)) - dayMs(today)) < Math.abs(dayMs(isoOf(best, m, d)) - dayMs(today)) ? yy : best,
  );
}

/** Le prochain jour de la semaine (aujourd'hui compris). */
function nextWeekday(wd: number, today: string): string {
  return addDays(today, (wd - weekdayOf(today) + 7) % 7);
}

interface DayRead {
  day: string | null;
  approx: boolean;
  issues: string[];
}

function readDay(raw: string, today: string): DayRead {
  const s = fold(raw);
  const approx = /~|\bvers\b|\benviron\b|\bapprox|\bautour du\b/.test(s);
  const issues: string[] = [];
  if (/\bapres-demain\b|\bapres demain\b/.test(s)) return { day: addDays(today, 2), approx, issues };
  if (/\bdemain\b/.test(s)) return { day: addDays(today, 1), approx, issues };
  if (/\baujourd'?hui\b|\bce soir\b|\bce matin\b|\bcet aprem|\bcet apres-midi\b/.test(s)) return { day: today, approx, issues };

  const weekday = WEEKDAYS.find(([re]) => re.test(s))?.[1] ?? null;
  let y: number | null = null;
  let m: number | null = null;
  let d: number | null = null;
  const numeric = /\b(\d{1,2})[/.](\d{1,2})(?:[/.](\d{2}|\d{4}))?\b/.exec(s);
  if (numeric) {
    d = Number(numeric[1]);
    m = Number(numeric[2]);
    if (numeric[3]) y = numeric[3].length === 2 ? 2000 + Number(numeric[3]) : Number(numeric[3]);
  } else {
    const month = MONTHS.find(([re]) => re.test(s));
    const num = /\b(\d{1,2})(?:er)?\b/.exec(s);
    if (month && num) {
      m = month[1];
      d = Number(num[1]);
      const year = /\b(20\d{2})\b/.exec(s);
      if (year) y = Number(year[1]);
    }
  }
  if (m !== null && d !== null) {
    const year = y ?? nearestYear(m, d, today);
    if (year === null || !validDate(year, m, d)) {
      return { day: null, approx, issues: [`date impossible : « ${raw.trim()} »`] };
    }
    const day = isoOf(year, m, d);
    if (weekday !== null && weekdayOf(day) !== weekday) {
      issues.push(`le ${pad(d)}/${pad(m)} est un ${WEEKDAY_NAMES[weekdayOf(day)]}, pas un ${WEEKDAY_NAMES[weekday]}`);
    }
    return { day, approx, issues };
  }
  if (weekday !== null) return { day: nextWeekday(weekday, today), approx, issues };
  return { day: null, approx, issues: [`date non lue : « ${raw.trim()} »`] };
}

/**
 * Le « quand » d'une échéance à partir des mots cités : le jour (« Mardi 20/10 », « ~ven 30/10 »,
 * « jeudi », « demain », « 6 novembre »), l'heure (« 13h00–13h30 », « ~11h50 », « avant
 * minuit ») et la durée (« 80 min »). L'année est celle qui met le jour le plus près
 * d'aujourd'hui ; un jour de la semaine seul est le prochain (aujourd'hui compris).
 */
export function readWhen(q: WhenQuotes, today: string, tz: string = DEFAULT_TIME_ZONE): When {
  const issues: string[] = [];
  const dayRead = q.date?.trim() ? readDay(q.date, today) : null;
  if (dayRead) issues.push(...dayRead.issues);
  const timeRead = q.time?.trim() ? readTime(q.time) : null;
  if (q.time?.trim() && !timeRead) issues.push(`heure non lue : « ${q.time.trim()} »`);
  const durationMin = readDuration(q.duration) ?? timeRead?.durationMin ?? null;
  if (q.duration?.trim() && readDuration(q.duration) === null) issues.push(`durée non lue : « ${q.duration.trim()} »`);

  // Une heure sans jour : le jour n'est pas dit, on ne le devine pas.
  const day = dayRead?.day ?? null;
  if (!day) {
    if (timeRead && !dayRead) issues.push("heure sans jour : le jour n'est pas dit");
    return { precision: "none", day: null, time: null, at: null, durationMin, issues };
  }
  const approx = (dayRead?.approx ?? false) || (timeRead?.approx ?? false);
  const time = timeRead?.time ?? null;
  const at = time ? zonedInstant(day, time, tz) : null;
  return { precision: approx ? "approx" : time ? "time" : "day", day, time, at, durationMin, issues };
}

/** Le jour prévu (« à faire mercredi ») : un jour, ou null s'il n'est pas lisible. */
export function readPlanDay(raw: string | null | undefined, today: string): string | null {
  if (!raw?.trim()) return null;
  const r = readDay(raw, today);
  return r.issues.length ? null : r.day;
}
