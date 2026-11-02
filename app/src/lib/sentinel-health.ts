/**
 * Réglages (propriétaire) › Santé — module pur. Lit les passages de la sentinelle
 * (`sentinel_run`, migration 197, docs/SENTINELLE.md) : un passage par heure, chaque étape avec
 * son statut, son nom, sa durée et sa phrase. Rien d'un compte n'y figure.
 * Testé par `__tests__/sentinel-health.test.mts`.
 */

export type HealthStatus = "ok" | "fail" | "warn" | "skip";

export interface HealthStep {
  id: string;
  label: string;
  status: HealthStatus;
  ms: number;
  detail: string;
}

export interface HealthRun {
  startedAt: string;
  ok: boolean;
  version: string | null;
  steps: HealthStep[];
}

export interface StepHealth {
  id: string;
  label: string;
  /** Le dernier passage où l'étape a vraiment tourné (pas « skip »). */
  last: (HealthStep & { at: string }) | null;
  /** Sur 24 h : passages au vert sur passages où l'étape a tourné. */
  ok: number;
  ran: number;
  medianMs: number | null;
}

const STATUSES = new Set<HealthStatus>(["ok", "fail", "warn", "skip"]);

export const STATUS_LABELS: Record<HealthStatus, string> = {
  ok: "au vert",
  fail: "en panne",
  warn: "à regarder",
  skip: "pas ce passage",
};

function step(raw: unknown): HealthStep | null {
  if (!raw || typeof raw !== "object") return null;
  const s = raw as Record<string, unknown>;
  if (typeof s.id !== "string" || !STATUSES.has(s.status as HealthStatus)) return null;
  return {
    id: s.id,
    label: typeof s.label === "string" && s.label ? s.label : s.id,
    status: s.status as HealthStatus,
    ms: typeof s.ms === "number" && Number.isFinite(s.ms) ? s.ms : 0,
    detail: typeof s.detail === "string" ? s.detail : "",
  };
}

/** Lignes de `sentinel_run` (les plus récentes d'abord) → passages ; une ligne illisible est ignorée. */
export function parseRuns(rows: unknown): HealthRun[] {
  if (!Array.isArray(rows)) return [];
  const out: HealthRun[] = [];
  for (const r of rows) {
    if (!r || typeof r !== "object") continue;
    const row = r as Record<string, unknown>;
    if (typeof row.started_at !== "string" || !Array.isArray(row.steps)) continue;
    out.push({
      startedAt: row.started_at,
      ok: row.ok === true,
      version: typeof row.version === "string" ? row.version : null,
      steps: row.steps.map(step).filter((s): s is HealthStep => s !== null),
    });
  }
  return out;
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const v = [...values].sort((a, b) => a - b);
  const mid = Math.floor(v.length / 2);
  return v.length % 2 ? v[mid]! : Math.round((v[mid - 1]! + v[mid]!) / 2);
}

/** Une ligne par étape, dans l'ordre du dernier passage : son dernier état et ses 24 dernières heures. */
export function stepHealth(runs: HealthRun[], now: Date = new Date()): StepHealth[] {
  const since = now.getTime() - 24 * 3600_000;
  const order: string[] = [];
  const byId = new Map<string, StepHealth & { times: number[] }>();
  for (const run of runs) {
    for (const s of run.steps) {
      let h = byId.get(s.id);
      if (!h) {
        h = { id: s.id, label: s.label, last: null, ok: 0, ran: 0, medianMs: null, times: [] };
        byId.set(s.id, h);
        order.push(s.id);
      }
      if (s.status === "skip") continue;
      if (!h.last) h.last = { ...s, at: run.startedAt };
      if (Date.parse(run.startedAt) >= since) {
        h.ran += 1;
        if (s.status === "ok") h.ok += 1;
        h.times.push(s.ms);
      }
    }
  }
  return order.map((id) => {
    const { times, ...h } = byId.get(id)!;
    return { ...h, medianMs: median(times) };
  });
}

export function secondsLabel(ms: number | null): string {
  if (ms === null) return "—";
  return ms >= 10_000 ? `${Math.round(ms / 1000)} s` : `${(ms / 1000).toFixed(1).replace(".", ",")} s`;
}

/** Démonstration (sans Supabase) : deux passages, une panne. */
export const MOCK_SENTINEL_RUNS = [
  {
    started_at: "2026-11-02T09:17:00Z",
    ok: false,
    version: "demo",
    steps: [
      { id: "landing", label: "Landing → page de connexion", status: "ok", ms: 3200, detail: "landing en 1211 ms ; « Créer mon compte » et « Connexion » mènent à /login." },
      { id: "email-link", label: "Connexion par lien (avec faux scanner)", status: "fail", ms: 21000, detail: "après le passage du faux scanner, le lien ne connecte plus : retour sur /login?error=invalid." },
      { id: "pages", label: "Parcours abonné : les écrans", status: "ok", ms: 18000, detail: "8 écrans ouverts sans erreur ; le plus lent en 3,1 s." },
    ],
  },
  {
    started_at: "2026-11-02T08:17:00Z",
    ok: true,
    version: "demo",
    steps: [
      { id: "landing", label: "Landing → page de connexion", status: "ok", ms: 3100, detail: "landing en 1180 ms." },
      { id: "email-link", label: "Connexion par lien (avec faux scanner)", status: "skip", ms: 0, detail: "pas à cette heure-ci." },
      { id: "pages", label: "Parcours abonné : les écrans", status: "ok", ms: 17000, detail: "8 écrans ouverts sans erreur." },
    ],
  },
];
