/**
 * Taux de réussite de « Candidater » par plateforme — module pur (page d'administration du
 * propriétaire, migration 093 `apply_platform_stats`).
 *
 * La base rend des comptes par (canal, étape, plateforme, issue, raison) ; ici ils deviennent
 * les lignes que la page montre. Rien de ce que la base rend n'est cru sur parole : une
 * ligne mal formée est écartée.
 */
import { AGGREGATOR_LABELS, PLATFORM_LABELS, type Platform } from "./ats";

export type StatChannel = "copilot" | "cloud";
export type StatOutcome = "sent" | "ready" | "blocked" | "abandoned" | "pending";

export interface StatRow {
  channel: StatChannel;
  /** Copilote : `fill`. Cloud : `plan`, `dry_run` ou `send`. */
  step: string;
  platform: string;
  outcome: StatOutcome;
  reason: string | null;
  n: number;
  /** Parmi ces `n`, combien avaient un dossier rempli. */
  prepared: number;
}

export interface PlatformLine {
  key: string;
  label: string;
  /** Lancées : toutes issues confondues. */
  started: number;
  prepared: number;
  sent: number;
  blocked: number;
  abandoned: number;
  pending: number;
  /** Envoyées sur lancées, en pourcentage entier. */
  sentRate: number;
  /** Pourquoi c'est bloqué, du plus fréquent au moins fréquent. */
  reasons: { label: string; n: number }[];
  /** Où attend ce qui est en route. */
  waiting: { label: string; n: number }[];
}

const OUTCOMES: readonly StatOutcome[] = ["sent", "ready", "blocked", "abandoned", "pending"];
const STEP_LABELS: Record<string, string> = { plan: "préparation", dry_run: "essai à blanc", send: "envoi" };
const STEP_ORDER = ["fill", "plan", "dry_run", "send"];

/** Les codes fermés de la base (`copilot_run.blocked_reason`, `apply_job.result.reason`), dits en clair. */
const REASON_LABELS: Record<string, string> = {
  // Copilote
  login_required: "connexion demandée par le site",
  posting_closed: "annonce fermée",
  no_form: "pas de formulaire sur la page",
  needs_permission: "accès au site pas accordé",
  unsupported: "formulaire non géré",
  error: "erreur",
  queued: "jamais ouverte",
  interrupted: "onglet fermé en route",
  // Cloud
  gone: "candidature supprimée",
  profile: "profil candidat vide",
  sealed: "réponses protégées illisibles",
  changed: "dossier modifié depuis la demande",
  stale: "profil modifié depuis la préparation",
  send_closed: "envoi par le cloud fermé",
  send_cap: "plafond d'envois du jour",
  quota: "quota du plan atteint",
  unreachable: "formulaire injoignable",
  out_of_scope: "offre hors cible",
  duplicate: "déjà une candidature pour ce poste",
  handover: "formulaire pas mené au bout",
  captcha: "protection anti-robot",
  crash: "panne de l'essai",
  send_interrupted: "envoi interrompu",
  dry_run_failed: "essai à blanc pas concluant",
  failed: "échec sans raison notée",
  needs_human: "à finir à la main, sans raison notée",
};

const SOURCE_LABELS: Record<string, string> = { unknown: "Plateforme inconnue", manual: "Ajout manuel", custom: "Source directe" };

function platformLabel(name: string): string {
  return PLATFORM_LABELS[name as Platform] ?? AGGREGATOR_LABELS[name as keyof typeof AGGREGATOR_LABELS] ?? SOURCE_LABELS[name] ?? name;
}

const count = (value: unknown): number | null => (typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : null);

/** Les lignes rendues par `apply_platform_stats`, assainies. */
export function parseStats(raw: unknown): StatRow[] {
  if (!Array.isArray(raw)) return [];
  const rows: StatRow[] = [];
  for (const item of raw as Record<string, unknown>[]) {
    if (!item || typeof item !== "object") continue;
    const n = count(item.n);
    const prepared = count(item.prepared);
    if ((item.channel !== "copilot" && item.channel !== "cloud") || !OUTCOMES.includes(item.outcome as StatOutcome)) continue;
    if (typeof item.platform !== "string" || !item.platform || typeof item.step !== "string" || n === null || n === 0 || prepared === null) continue;
    rows.push({
      channel: item.channel,
      step: item.step,
      platform: item.platform.slice(0, 40),
      outcome: item.outcome as StatOutcome,
      reason: typeof item.reason === "string" && item.reason ? item.reason.slice(0, 40) : null,
      n,
      prepared: Math.min(prepared, n),
    });
  }
  return rows;
}

const byCount = (tally: Map<string, number>): { label: string; n: number }[] =>
  [...tally].map(([code, n]) => ({ label: REASON_LABELS[code] ?? code, n })).sort((a, b) => b.n - a.n || a.label.localeCompare(b.label));

/** Une ligne par plateforme (et par étape pour le cloud), les plus utilisées d'abord. */
export function platformLines(rows: StatRow[], channel: StatChannel): PlatformLine[] {
  const groups = new Map<string, { platform: string; step: string; rows: StatRow[] }>();
  for (const row of rows) {
    if (row.channel !== channel) continue;
    const key = `${row.platform}/${row.step}`;
    const group = groups.get(key) ?? { platform: row.platform, step: row.step, rows: [] };
    group.rows.push(row);
    groups.set(key, group);
  }
  const total = new Map<string, number>();
  for (const g of groups.values()) total.set(g.platform, (total.get(g.platform) ?? 0) + g.rows.reduce((sum, r) => sum + r.n, 0));

  return [...groups.entries()]
    .sort(([, a], [, b]) => (total.get(b.platform) ?? 0) - (total.get(a.platform) ?? 0) || a.platform.localeCompare(b.platform) || STEP_ORDER.indexOf(a.step) - STEP_ORDER.indexOf(b.step))
    .map(([key, g]): PlatformLine => {
      const sum = (outcome?: StatOutcome): number => g.rows.filter((r) => !outcome || r.outcome === outcome).reduce((s, r) => s + r.n, 0);
      const tally = (outcome: StatOutcome): Map<string, number> => {
        const map = new Map<string, number>();
        for (const r of g.rows) if (r.outcome === outcome && r.reason) map.set(r.reason, (map.get(r.reason) ?? 0) + r.n);
        return map;
      };
      const started = sum();
      const step = STEP_LABELS[g.step];
      return {
        key,
        label: step ? `${platformLabel(g.platform)} · ${step}` : platformLabel(g.platform),
        started,
        prepared: g.rows.reduce((s, r) => s + r.prepared, 0),
        sent: sum("sent"),
        blocked: sum("blocked"),
        abandoned: sum("abandoned"),
        pending: sum("pending"),
        sentRate: Math.round((sum("sent") / started) * 100),
        reasons: byCount(tally("blocked")),
        waiting: byCount(tally("pending")),
      };
    });
}

/** Ce qui n'est pas parti, et pourquoi : bloquées par raison, fermées, en route. « — » : rien. */
export function whyLine(line: PlatformLine): string {
  // « × 3 » ne se détache jamais de ce qu'il compte (espaces insécables).
  const times = (label: string, n: number): string => `${label}\u00a0×\u00a0${n}`;
  const tally = (list: { label: string; n: number }[]): string => list.map((r) => times(r.label, r.n)).join(", ");
  const parts = [
    tally(line.reasons),
    line.abandoned ? times("fermées par la personne", line.abandoned) : "",
    line.pending ? `${times("en route", line.pending)}${line.waiting.length ? ` (${tally(line.waiting)})` : ""}` : "",
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : "—";
}

/**
 * Le cloud ne s'additionne pas d'une étape à l'autre (une candidature y passe plusieurs fois) :
 * chaque étape a son taux — abouties (dossier prêt, essai concluant, envoi fait) sur lancées.
 */
export function doneRate(line: PlatformLine): number {
  return Math.round((line.prepared / line.started) * 100);
}

/** Le total d'un tableau ; `sentRate` null : rien de lancé. */
export function totalOf(lines: PlatformLine[]): { started: number; prepared: number; sent: number; blocked: number; sentRate: number | null } {
  const add = (pick: (l: PlatformLine) => number): number => lines.reduce((s, l) => s + pick(l), 0);
  const started = add((l) => l.started);
  const sent = add((l) => l.sent);
  return { started, prepared: add((l) => l.prepared), sent, blocked: add((l) => l.blocked), sentRate: started ? Math.round((sent / started) * 100) : null };
}
