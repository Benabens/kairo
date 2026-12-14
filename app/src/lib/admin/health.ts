/**
 * Administration › Santé (admin v2, lot 4) : règles pures, lues sur `admin_health()` (migration 248)
 * ou, sans elle, sur la clé `health` d'`admin_overview()` (245). Tâches du jour (les crons Railway de
 * `docs/CRONS.md`, jamais lus chez Railway par l'app : la sentinelle le fait), file de l'IA, échecs par
 * cause, marge de la base, interrupteurs, support. Testé dans `lib/__tests__/admin-health.test.mts`.
 */

import { plural } from "./admin-core";
import { ERROR_KIND_LABELS } from "./ai-cost";

// ---------------------------------------------------------------------------------------------
// Horaires cron (5 champs, UTC, forme de Railway) — même lecture que `sentinelle/src/cron.ts`.
// ---------------------------------------------------------------------------------------------
interface Schedule {
  minutes: Set<number>;
  hours: Set<number>;
  days: Set<number>;
  months: Set<number>;
  weekdays: Set<number>;
  dayRestricted: boolean;
  weekdayRestricted: boolean;
}

function field(spec: string, min: number, max: number): Set<number> {
  const out = new Set<number>();
  for (const part of spec.split(",")) {
    const [range = "*", stepRaw] = part.split("/");
    const step = stepRaw === undefined ? 1 : Number(stepRaw);
    let lo = min;
    let hi = max;
    if (range !== "*") {
      const [a, b] = range.split("-");
      lo = Number(a);
      hi = b === undefined ? (stepRaw === undefined ? lo : max) : Number(b);
    }
    if (![lo, hi, step].every(Number.isInteger) || step < 1 || lo < min || hi > max || lo > hi) {
      throw new Error(`horaire cron illisible : ${spec}`);
    }
    for (let v = lo; v <= hi; v += step) out.add(v);
  }
  return out;
}

function parseCron(expr: string): Schedule {
  const parts = expr.trim().split(/\s+/);
  if (parts.length !== 5) throw new Error(`horaire cron illisible : ${expr}`);
  const [m, h, dom, mon, dow] = parts as [string, string, string, string, string];
  const weekdays = field(dow, 0, 7);
  if (weekdays.has(7)) weekdays.add(0);
  return {
    minutes: field(m, 0, 59),
    hours: field(h, 0, 23),
    days: field(dom, 1, 31),
    months: field(mon, 1, 12),
    weekdays,
    dayRestricted: dom !== "*",
    weekdayRestricted: dow !== "*",
  };
}

function matches(s: Schedule, d: Date): boolean {
  if (!s.minutes.has(d.getUTCMinutes()) || !s.hours.has(d.getUTCHours()) || !s.months.has(d.getUTCMonth() + 1)) return false;
  const dom = s.days.has(d.getUTCDate());
  const dow = s.weekdays.has(d.getUTCDay());
  if (s.dayRestricted && s.weekdayRestricted) return dom || dow;
  return dom && dow;
}

/** Cherche minute par minute (35 jours au plus) dans le sens donné ; `from` compris. */
function walk(expr: string, from: Date, step: 1 | -1): Date | null {
  const s = parseCron(expr);
  const d = new Date(from);
  d.setUTCSeconds(0, 0);
  for (let i = 0; i < 35 * 24 * 60; i++) {
    if (matches(s, d)) return new Date(d);
    d.setUTCMinutes(d.getUTCMinutes() + step);
  }
  return null;
}

/** Le dernier créneau prévu à `at` ou avant. */
export function previousSlot(expr: string, at: Date): Date | null {
  return walk(expr, at, -1);
}

/** Le prochain créneau prévu strictement après `at`. */
export function nextSlot(expr: string, at: Date): Date | null {
  return walk(expr, new Date(Math.floor(at.getTime() / 60_000) * 60_000 + 60_000), 1);
}

// ---------------------------------------------------------------------------------------------
// Tâches du jour
// ---------------------------------------------------------------------------------------------
export interface Task {
  key: "scan" | "season" | "digest" | "backup" | "models" | "sentinel";
  label: string;
  /** Le service Railway (nommé dans la phrase et les mesures de la sentinelle, jamais à l'écran). */
  service: string;
  /** Horaire UTC, recopié de `docs/CRONS.md` (et des services Railway) : à changer aux trois endroits. */
  cron: string;
}

export const TASKS: readonly Task[] = [
  { key: "scan", label: "Recherche d’offres", service: "kairo-scan", cron: "0 6 * * *" },
  { key: "season", label: "Passes de la journée", service: "kairo-season", cron: "23 8,11,14,17,20 * * *" },
  { key: "digest", label: "Résumé du matin", service: "kairo-digest", cron: "15 8 * * *" },
  { key: "backup", label: "Sauvegarde", service: "kairo-backup", cron: "40 2 * * *" },
  { key: "models", label: "Veille des modèles", service: "kairo-models-watch", cron: "23 5 * * 1" },
  { key: "sentinel", label: "Contrôle horaire", service: "kairo-sentinelle", cron: "17 * * * *" },
];

/** Un cron peut démarrer en retard (file Railway) : même marge que la sentinelle (`CRON_GRACE_MS`). */
export const CRON_GRACE_MS = 90 * 60_000;

export type TaskState = "on_time" | "late" | "never" | "unknown";

export interface TaskFacts {
  /** Dernier passage connu (base ou mesure de la sentinelle), ISO. */
  lastRunAt: string | null;
  /** `true` : une source en base date cette tâche (aucune date = jamais passée). */
  known: boolean;
  /** La dernière sentinelle l'a vue en retard (ou sans horaire). */
  flagged: boolean;
  /** Date venue seulement de la sentinelle : l'heure de son relevé (une sentinelle arrêtée ne prouve aucun retard). */
  checkedAt?: string | null;
  /**
   * Le verdict de la mesure `<service>_age_min` à l'heure du relevé (en retard ou non). Présent, il passe
   * avant le nom dans la phrase de la sentinelle, coupée à 300 caractères au-delà de trois retards.
   */
  lateAtCheck?: boolean;
}

/** Même règle que `railwayProblems` (sentinelle) : à l'instant `at`, le dernier créneau, moins la marge, doit être couvert. */
function lateAt(cron: string, lastRunAt: string, at: Date): { late: boolean; due: Date | null } {
  const due = previousSlot(cron, new Date(at.getTime() - CRON_GRACE_MS));
  return { late: due !== null && new Date(lastRunAt).getTime() < due.getTime() - 5 * 60_000, due };
}

/** La mesure d'abord, puis le nom dans la phrase de la sentinelle, puis l'horaire face au dernier passage connu. */
export function taskState(task: Task, f: TaskFacts, now: Date): TaskState {
  if (f.lateAtCheck ?? f.flagged) return "late";
  if (!f.lastRunAt) return f.known ? "never" : "unknown";
  const { late, due } = lateAt(task.cron, f.lastRunAt, now);
  if (late && due) {
    // Personne n'a regardé depuis que le créneau est dû : on ne sait pas.
    return f.checkedAt && new Date(f.checkedAt).getTime() < due.getTime() + CRON_GRACE_MS ? "unknown" : "late";
  }
  return "on_time";
}

// ---------------------------------------------------------------------------------------------
// Lecture du jsonb (248, ou repli sur la clé `health` d'`admin_overview`)
// ---------------------------------------------------------------------------------------------
type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : null);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const num = (v: unknown): number => (typeof v === "number" ? v : Number(v ?? 0) || 0);
const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

export interface TaskFactsRow extends TaskFacts {
  key: Task["key"];
  label: string;
  cron: string;
}

export interface Queue {
  waiting: number;
  /** Le plus ancien travail en file (heure prévue), ISO. */
  oldestAt: string | null;
  running: number;
  stuck: number;
  tone: "ok" | "warn";
}

export interface FailureGroup {
  /** `llm_job.error_kind` (245), « unknown » sans catégorie. */
  kind: string;
  label: string;
  count: number;
  /** Les travaux de cette cause, pour « Rejouer cette cause » (vide sans la 248). */
  ids: string[];
}

export interface QuotaFacts {
  sober: boolean;
  at: string | null;
  /** Premier jour du cycle (« 2026-11-13 »), `quota_guard.cycle`. */
  cycle: string | null;
  last: { key: string; ratio: number; projected: number }[];
}

export type SwitchName = "scan" | "ai_scoring" | "gmail_sync" | "mcp_write";

export interface SwitchRow {
  name: SwitchName;
  label: string;
  enabled: boolean;
  reason: string | null;
  updatedAt: string | null;
}

export interface Deletion {
  accountId: string;
  email: string | null;
  actor: "self" | "owner";
  startedAt: string;
}

export interface Blocked {
  userId: string;
  email: string | null;
  reason: string;
  blockedAt: string | null;
}

export interface Health {
  /** `false` : la base n'a pas la 248 (repli sur `admin_overview`), certaines sections le disent. */
  complete: boolean;
  tasks: TaskFactsRow[];
  /** `null` sans la 248. */
  queue: Queue | null;
  failed: { rows: FailureGroup[]; total: number };
  quota: QuotaFacts | null;
  switches: SwitchRow[] | null;
  support: { deletions: Deletion[]; blocked: Blocked[] } | null;
  /** La phrase de la sentinelle a atteint sa coupe (300 caractères) : elle ne nomme pas tous les retards. */
  sentinelCut: boolean;
}

/** `sentinelle/src/notify.ts` coupe le détail d'une étape à 300 caractères. */
const SENTINEL_DETAIL_MAX = 300;
const cutDetail = (sentinel: Obj | null): boolean => {
  const crons = obj(sentinel?.crons);
  return crons?.status === "fail" && (str(crons.detail)?.length ?? 0) >= SENTINEL_DETAIL_MAX;
};

/** Le plus récent de deux instants ISO (l'un ou l'autre peut manquer). */
function latest(a: string | null, b: string | null): string | null {
  if (!a) return b;
  if (!b) return a;
  return new Date(a).getTime() >= new Date(b).getTime() ? a : b;
}

/** Un service nommé dans la phrase d'échec de l'étape « crons » (« kairo-x n'a pas tourné… ; kairo-y … »). */
function namedIn(detail: string, service: string): boolean {
  return detail.split(/\s*;\s*/).some((part) => part.startsWith(`${service} `));
}

function readTasks(sentinel: Obj | null, sources: Partial<Record<Task["key"], string | null>>, knownKeys: Set<Task["key"]>): TaskFactsRow[] {
  const crons = obj(sentinel?.crons);
  const checkedAt = str(sentinel?.started_at);
  const metrics = obj(crons?.metrics) ?? {};
  const failing = crons?.status === "fail" ? (str(crons.detail) ?? "") : "";
  return TASKS.map((t) => {
    // Âge du dernier passage mesuré par la sentinelle (minutes), rapporté à l'heure de son passage.
    const age = metrics[`${t.service.replace(/-/g, "_")}_age_min`];
    const measured = checkedAt && typeof age === "number" ? new Date(new Date(checkedAt).getTime() - age * 60_000).toISOString() : null;
    const direct = sources[t.key] ?? null;
    const lastRunAt = latest(direct, measured);
    // Vue en retard par la dernière sentinelle, sauf si un passage est venu depuis.
    const flagged =
      failing !== "" && namedIn(failing, t.service) && !(lastRunAt && checkedAt && new Date(lastRunAt).getTime() > new Date(checkedAt).getTime());
    const fromSentinel = measured !== null && lastRunAt === measured && lastRunAt !== direct;
    return {
      key: t.key,
      label: t.label,
      cron: t.cron,
      lastRunAt,
      known: knownKeys.has(t.key) || measured !== null,
      flagged,
      ...(fromSentinel ? { checkedAt } : {}),
      ...(measured && lastRunAt && checkedAt ? { lateAtCheck: lateAt(t.cron, lastRunAt, new Date(checkedAt)).late } : {}),
    };
  });
}

/** `llm_job.error_kind` (245) en mots, comme l'onglet IA. */
const KIND_LABELS: Record<string, string> = ERROR_KIND_LABELS;

function failureGroups(entries: { kind: string; count: number; ids: string[] }[]): Health["failed"] {
  const by = new Map<string, FailureGroup>();
  for (const e of entries) {
    if (e.count <= 0) continue;
    const kind = KIND_LABELS[e.kind] ? e.kind : "unknown";
    const g = by.get(kind) ?? { kind, label: KIND_LABELS[kind], count: 0, ids: [] };
    g.count += e.count;
    g.ids.push(...e.ids);
    by.set(kind, g);
  }
  // La plus fréquente d'abord ; « Autre erreur », fourre-tout, toujours en dernier.
  const last = (g: FailureGroup): number => (g.kind === "unknown" ? 1 : 0);
  const rows = [...by.values()].sort((a, b) => last(a) - last(b) || b.count - a.count || a.label.localeCompare(b.label));
  return { rows, total: rows.reduce((s, r) => s + r.count, 0) };
}

function readQuota(q: Obj | null): QuotaFacts | null {
  if (!q) return null;
  const last = Object.entries(obj(q.last) ?? {})
    .map(([key, v]) => ({ key, ratio: num(obj(v)?.ratio), projected: num(obj(v)?.projected) }))
    .filter((m) => obj((obj(q.last) ?? {})[m.key]) !== null);
  return { sober: q.sober_mode === true, at: str(q.at), cycle: str(q.cycle), last };
}

export const SWITCHES: readonly {
  name: SwitchName;
  label: string;
  /** Dans une phrase. */
  the: string;
  /** « coupée », accordé au libellé. */
  cut: string;
  off: string;
  on: string;
}[] = [
  { name: "scan", label: "Recherche d’offres", the: "la recherche d’offres", cut: "coupée", off: "plus aucune passe ne lit les sites, le bouton « Scanner » se tait", on: "les passes reprennent à leur prochain créneau" },
  { name: "ai_scoring", label: "Notation par l’IA", the: "la notation par l’IA", cut: "coupée", off: "plus aucun travail d’IA ne part, ceux en file attendent", on: "les travaux en file repartent" },
  { name: "gmail_sync", label: "Courrier", the: "la lecture du courrier", cut: "coupé", off: "la lecture de Gmail et les nouvelles connexions s’arrêtent", on: "la lecture de Gmail reprend" },
  { name: "mcp_write", label: "Écritures de Claude", the: "les écritures de Claude", cut: "coupées", off: "Claude lit encore Kairo mais n’y écrit plus rien", on: "Claude peut de nouveau écrire dans Kairo" },
];

function readSwitches(list: unknown[]): SwitchRow[] {
  const by = new Map(list.map((x) => [str(obj(x)?.name), obj(x)!]));
  return SWITCHES.map(({ name, label }) => {
    const s = by.get(name);
    return { name, label, enabled: s?.enabled !== false, reason: str(s?.reason), updatedAt: str(s?.updated_at) };
  });
}

function readSupport(r: Obj): NonNullable<Health["support"]> {
  const deletions = arr(r.deletions)
    .map(obj)
    .filter((d): d is Obj => d !== null && str(d.started_at) !== null)
    .map((d) => ({ accountId: String(d.account_id ?? ""), email: str(d.email), actor: d.actor === "owner" ? ("owner" as const) : ("self" as const), startedAt: String(d.started_at) }))
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  const blocked = arr(r.blocked)
    .map(obj)
    .filter((b): b is Obj => b !== null)
    .map((b) => ({ userId: String(b.user_id ?? ""), email: str(b.email), reason: str(b.reason) ?? "sans raison notée", blockedAt: str(b.blocked_at) }))
    .sort((a, b) => (b.blockedAt ?? "").localeCompare(a.blockedAt ?? ""));
  return { deletions, blocked };
}

export function readHealth(raw: unknown, overviewHealth: unknown): Health {
  const r = obj(raw);
  if (r) {
    const sentinel = obj(r.sentinel);
    const tasks = readTasks(
      sentinel,
      {
        scan: str(obj(r.scan)?.started_at),
        season: str(obj(r.season)?.started_at),
        digest: str(r.digest_at),
        sentinel: str(sentinel?.started_at),
      },
      new Set(["scan", "season", "digest", "sentinel"]),
    );
    const q = obj(r.queue);
    const queue: Queue | null = q
      ? { waiting: num(q.waiting), oldestAt: str(q.oldest_waiting_at), running: num(q.running), stuck: num(q.stuck), tone: "ok" }
      : null;
    if (queue) queue.tone = queue.stuck > 0 ? "warn" : "ok";
    const failed = failureGroups(
      arr(r.failed)
        .map(obj)
        .filter((f): f is Obj => f !== null)
        .map((f) => ({ kind: str(f.kind) ?? "unknown", count: num(f.count), ids: arr(f.ids).filter((id): id is string => typeof id === "string") })),
    );
    return {
      complete: true,
      tasks,
      queue,
      failed,
      quota: readQuota(obj(r.quota)),
      switches: Array.isArray(r.switches) ? readSwitches(r.switches) : null,
      support: Array.isArray(r.deletions) || Array.isArray(r.blocked) ? readSupport(r) : null,
      sentinelCut: cutDetail(sentinel),
    };
  }
  // Sans la 248 : le dernier scan (sans distinguer le matin des passes), la dernière sentinelle, les
  // échecs par cause (sans les travaux) et le quota d'`admin_overview` ; file, interrupteurs, support : non lus.
  const o = obj(overviewHealth);
  const sentinel = obj(o?.sentinel);
  const tasks = readTasks(
    sentinel,
    { scan: str(obj(o?.last_scan)?.started_at), sentinel: str(sentinel?.started_at) },
    new Set(o ? (["scan", "sentinel"] as const) : []),
  );
  const failed = failureGroups(Object.entries(obj(o?.jobs_failed_by_kind) ?? {}).map(([kind, n]) => ({ kind, count: num(n), ids: [] })));
  return { complete: false, tasks, queue: null, failed, quota: readQuota(obj(o?.quota)), switches: null, support: null, sentinelCut: cutDetail(sentinel) };
}

/** Une file à regarder : un travail bloqué, ou le plus ancien en attente depuis plus d'une heure. */
export function queueTone(q: Queue, now: Date): "ok" | "warn" {
  if (q.stuck > 0) return "warn";
  return q.oldestAt && now.getTime() - new Date(q.oldestAt).getTime() > 60 * 60_000 ? "warn" : "ok";
}

// ---------------------------------------------------------------------------------------------
// Écran
// ---------------------------------------------------------------------------------------------
const ZONE = "Europe/Zurich";
const DAY = new Intl.DateTimeFormat("en-CA", { timeZone: ZONE, year: "numeric", month: "2-digit", day: "2-digit" });
const TIME = new Intl.DateTimeFormat("fr-FR", { timeZone: ZONE, hour: "2-digit", minute: "2-digit" });
const DATE = new Intl.DateTimeFormat("fr-FR", { timeZone: ZONE, weekday: "short", day: "numeric", month: "short" });

/** « aujourd’hui à 07:02 », « hier à 23:40 », « demain à 07:00 », « lun. 14 déc. à 06:23 » (heure de Zurich). */
export function whenLabel(iso: string, now: Date): string {
  const d = new Date(iso);
  const days = Math.round((Date.parse(DAY.format(d)) - Date.parse(DAY.format(now))) / 86_400_000);
  const day = days === 0 ? "aujourd’hui" : days === -1 ? "hier" : days === 1 ? "demain" : DATE.format(d);
  return `${day} à ${TIME.format(d)}`;
}

export const TASK_STATE: Record<TaskState, { label: string; tone: "ok" | "warn" | "fail" | "none" }> = {
  on_time: { label: "À l’heure", tone: "ok" },
  late: { label: "En retard", tone: "fail" },
  never: { label: "Jamais vue", tone: "warn" },
  unknown: { label: "Non vérifiée", tone: "none" },
};

export interface TaskRow {
  key: Task["key"];
  label: string;
  state: TaskState;
  last: string;
  lastIso: string | null;
  next: string;
  nextIso: string | null;
}

export function taskRow(t: TaskFactsRow, now: Date): TaskRow {
  const task = TASKS.find((x) => x.key === t.key)!;
  const next = nextSlot(t.cron, now);
  return {
    key: t.key,
    label: t.label,
    state: taskState(task, t, now),
    last: t.lastRunAt ? whenLabel(t.lastRunAt, now) : t.known ? "jamais" : "pas de relevé",
    lastIso: t.lastRunAt,
    next: next ? whenLabel(next.toISOString(), now) : "—",
    nextIso: next?.toISOString() ?? null,
  };
}

// ---------------------------------------------------------------------------------------------
// Marge de la base (relevé quotidien `quota_guard.py`, docs/egress.md § Garde-fou)
// ---------------------------------------------------------------------------------------------
/** Les mesures du quota, dans l'ordre où la page les range (les données envoyées d'abord). */
export const METRIC_LABELS: Record<string, string> = { EGRESS: "Données envoyées", LOG_INGESTION: "Journaux" };
const PCT = new Intl.NumberFormat("fr-FR", { style: "percent", maximumFractionDigits: 0 });
const SHORT = new Intl.DateTimeFormat("fr-FR", { timeZone: "UTC", day: "numeric", month: "short" });
/** Seuils du relevé : prévenu à 50 %, mode sobre à 80 % (`THRESHOLDS`, `SOBER_AT`). */
const WARN_AT = 0.5;
const SOBER_AT = 0.8;

export interface BaseMargin {
  headline: string;
  /** La pire mesure seule (« 38 % »), le chiffre de la section. */
  used: string;
  rows: { key: string; label: string; ratio: number; used: string; projected: string; tone: "ok" | "warn" | "fail" }[];
  /** Part du cycle écoulée (0 à 1). */
  cycleElapsed: number;
  cycleEnds: string;
  sober: boolean;
  at: string | null;
}

export function baseMargin(q: QuotaFacts | null, now: Date): BaseMargin | null {
  if (!q || q.last.length === 0) return null;
  const rows = q.last.map((m) => {
    const level = Math.max(m.ratio, m.projected);
    return {
      key: m.key,
      label: METRIC_LABELS[m.key] ?? m.key,
      ratio: m.ratio,
      used: PCT.format(m.ratio),
      projected: `${PCT.format(m.projected)} en fin de cycle`,
      tone: level >= SOBER_AT ? ("fail" as const) : level >= WARN_AT ? ("warn" as const) : ("ok" as const),
    };
  });
  rows.sort((a, b) => (a.key === "EGRESS" ? -1 : b.key === "EGRESS" ? 1 : a.key.localeCompare(b.key)));
  const start = q.cycle ? new Date(`${q.cycle}T00:00:00Z`) : null;
  const end = start ? new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, start.getUTCDate())) : null;
  const elapsed = start && end ? Math.min(1, Math.max(0, (now.getTime() - start.getTime()) / (end.getTime() - start.getTime()))) : 0;
  const used = PCT.format(Math.max(...rows.map((r) => r.ratio)));
  return {
    headline: `${used} du quota utilisé`,
    used,
    rows,
    cycleElapsed: elapsed,
    cycleEnds: end ? SHORT.format(end) : "—",
    sober: q.sober,
    at: q.at,
  };
}

/** Ce que la bascule va faire, dit avant d'agir. */
export function switchPreview(name: SwitchName, enable: boolean): string {
  const s = SWITCHES.find((x) => x.name === name)!;
  return `${enable ? "Rallumer" : "Couper"} ${s.the} : ${enable ? s.on : s.off}. Effet en une minute au plus.`;
}

// ---------------------------------------------------------------------------------------------
// Support
// ---------------------------------------------------------------------------------------------
/** La fenêtre de suppression d'un compte (`kairo_owner_delete_begin`, 240) : au-delà, elle s'est arrêtée. */
export const DELETION_WINDOW_MS = 15 * 60_000;

/**
 * LA règle de « suppression arrêtée » : passé la fenêtre, plus rien ne la fait avancer, le compte existe
 * encore et la personne attend. Santé, Support et les listes lisent cette fonction, jamais le mot affiché.
 */
export function deletionStopped(d: Pick<Deletion, "startedAt">, now: Date): boolean {
  return now.getTime() - new Date(d.startedAt).getTime() > DELETION_WINDOW_MS;
}

export function deletionRows(list: Deletion[], now: Date): (Deletion & { stopped: boolean; state: "En cours" | "Arrêtée" })[] {
  return list.map((d) => {
    const stopped = deletionStopped(d, now);
    return { ...d, stopped, state: stopped ? "Arrêtée" : "En cours" };
  });
}

// ---------------------------------------------------------------------------------------------
// Le détail des travaux au téléphone
// ---------------------------------------------------------------------------------------------
/** Travaux montrés d'emblée au téléphone, où chacun prend plusieurs lignes. */
const JOBS_SHOWN = 3;

/**
 * Les premiers travaux, puis le reste derrière un pli dont le libellé compte les échecs et les blocages :
 * rien n'est caché sans être dit. Un pli pour un seul travail prendrait sa place : il reste visible.
 */
export function foldJobs<T extends { stuck: boolean }>(jobs: T[]): { first: T[]; rest: T[]; label: string | null } {
  if (jobs.length <= JOBS_SHOWN + 1) return { first: jobs, rest: [], label: null };
  const rest = jobs.slice(JOBS_SHOWN);
  const stuck = rest.filter((j) => j.stuck).length;
  const failed = rest.length - stuck;
  const what = !stuck
    ? ", tous en échec"
    : !failed
      ? ", tous bloqués"
      : ` : ${failed} en échec, ${stuck} ${stuck > 1 ? "bloqués" : "bloqué"}`;
  return { first: jobs.slice(0, JOBS_SHOWN), rest, label: `Voir les ${rest.length} autres${what}` };
}

// ---------------------------------------------------------------------------------------------
// La phrase de tête
// ---------------------------------------------------------------------------------------------

/** Ce qui ne va pas, en une phrase : rouge si quelque chose est cassé ou coupé, orange s'il faut regarder. */
export function healthReading(hl: Health, now: Date): { tone: "ok" | "warn" | "fail"; text: string } {
  // Dans l'ordre de la page : tâches, file, échecs, base, interrupteurs, support.
  const issues: { text: string; fail: boolean }[] = [];
  const states = hl.tasks.map((t) => ({ t, state: taskState(TASKS.find((x) => x.key === t.key)!, t, now) }));
  for (const { t, state } of states) {
    if (state === "late") issues.push({ text: `${t.label} en retard`, fail: true });
    if (state === "never") issues.push({ text: `${t.label} sans passage relevé`, fail: false });
  }
  if (hl.queue?.stuck) issues.push({ text: plural(hl.queue.stuck, "travail bloqué", "travaux bloqués"), fail: true });
  else if (hl.queue && queueTone(hl.queue, now) === "warn") issues.push({ text: "la file attend depuis plus d’une heure", fail: false });
  if (hl.failed.total) issues.push({ text: plural(hl.failed.total, "échec sur 14 jours", "échecs sur 14 jours"), fail: false });
  if (hl.quota?.sober) issues.push({ text: "mode sobre allumé", fail: false });
  for (const sw of hl.switches ?? []) {
    if (!sw.enabled) issues.push({ text: `${sw.label} ${SWITCHES.find((x) => x.name === sw.name)?.cut ?? "coupé"}`, fail: true });
  }
  const stopped = (hl.support?.deletions ?? []).filter((d) => deletionStopped(d, now)).length;
  if (stopped) issues.push({ text: `${plural(stopped, "suppression arrêtée", "suppressions arrêtées")} (voir Support)`, fail: true });
  if (issues.length) {
    return { tone: issues.some((i) => i.fail) ? "fail" : "warn", text: `À regarder : ${issues.map((i) => i.text).join(", ")}.` };
  }
  const unknown = states.filter((x) => x.state === "unknown").length;
  if (unknown) {
    return { tone: "ok", text: `Rien à signaler sur ce qui est relevé ; ${plural(unknown, "tâche n’est pas vérifiée", "tâches ne sont pas vérifiées")} ici.` };
  }
  return { tone: "ok", text: "Tout tourne : les six tâches sont passées à l’heure, rien n’attend." };
}

/** Les erreurs de l'app, du MCP et de la sentinelle : Sentry (org `benabens`), sans jeton. */
export const SENTRY_ISSUES_URL = "https://benabens.sentry.io/issues/?statsPeriod=24h";
