/**
 * Administration › IA — règles pures, sans réseau : la dépense du mois face au plafond global
 * (`KAIRO_SPEND_CAP_USD`) et sa projection, le coût par usage (libellés de `jobLabel`, jamais le nom
 * technique), les comptes qui coûtent le plus et leur marge, les comptes au plafond par compte
 * (`scoring/plans.py`, `llm_quota`), les échecs du mois par catégorie (`llm_job.error_kind`). Données :
 * `admin_overview() -> ai` (245) et `admin_ai_detail()` (247). Lecture défensive.
 */
import { jobLabel, marginCents, spendProjection, usd, usdToEurCents } from "./admin-core";
import { eurOfUsd } from "./morning";

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : null);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const num = (v: unknown): number => {
  const n = typeof v === "number" ? v : Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};
const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);
const rowsOf = (v: unknown): Obj[] => arr(v).map(obj).filter((o): o is Obj => o !== null);

// ---------------------------------------------------------------------------------------------
// IA ce mois-ci
// ---------------------------------------------------------------------------------------------
export type Tone = "ok" | "warn" | "fail";

export interface AiSpend {
  spentUsd: number;
  capUsd: number;
  projectedUsd: number;
  /** En euros entiers : « 16 € ». */
  value: string;
  of: string;
  projection: string;
  /** Les montants en dollars, au survol. */
  usdTitle: string;
  /** La projection en dollars, au survol. */
  projectionTitle: string;
  /** Rouge au plafond ; orange si la projection l'atteint ou à `NEAR_CAP` du plafond. */
  tone: Tone;
}

/** Même règle que la vue du matin (`morning.ts › spendState`), avec le plafond réel du worker. */
export function aiSpend(input: { spentUsd: number; last7DaysUsd: number }, capUsd: number, now: Date): AiSpend {
  const p = spendProjection({ spentUsd: input.spentUsd, last7DaysUsd: input.last7DaysUsd, now }, capUsd);
  const tone: Tone = input.spentUsd >= capUsd ? "fail" : p.alert || input.spentUsd >= capUsd * NEAR_CAP ? "warn" : "ok";
  return {
    spentUsd: input.spentUsd,
    capUsd,
    projectedUsd: p.projectedUsd,
    value: eurOfUsd(input.spentUsd),
    of: `sur ${eurOfUsd(capUsd)}`,
    projection: `${eurOfUsd(p.projectedUsd)} en fin de mois, à ce rythme`,
    usdTitle: `${usd(input.spentUsd)} sur ${usd(capUsd)} de plafond`,
    projectionTitle: `${usd(p.projectedUsd)} en fin de mois`,
    tone,
  };
}

/** La dépense lue dans `admin_overview() -> ai` (repli sur la clé de la 241). */
export function readSpend(raw: unknown): { spentUsd: number; last7DaysUsd: number } {
  const o = obj(raw) ?? {};
  const a = obj(o.ai);
  return a ? { spentUsd: num(a.spent_month_usd), last7DaysUsd: num(a.last_7_days_usd) } : { spentUsd: num(o.ai_cost_month_usd), last7DaysUsd: 0 };
}

// ---------------------------------------------------------------------------------------------
// La 247
// ---------------------------------------------------------------------------------------------
export interface AiDetail {
  byKind: unknown[];
  failedByKind: Record<string, number>;
  atCap: unknown[];
}

export function readAiDetail(raw: unknown): AiDetail | null {
  const d = obj(raw);
  if (!d) return null;
  const failed = obj(d.failed_by_kind) ?? {};
  return {
    byKind: arr(d.by_kind),
    failedByKind: Object.fromEntries(Object.entries(failed).map(([k, v]) => [k, num(v)])),
    atCap: arr(d.at_cap),
  };
}

// ---------------------------------------------------------------------------------------------
// Par usage
// ---------------------------------------------------------------------------------------------
export interface UsageRow {
  label: string;
  calls: number;
  costUsd: number;
  /** Coût moyen d'un appel ; `null` sans appel. */
  avgUsd: number | null;
}

/** Une ligne par libellé (deux noms techniques inconnus partagent « Autre travail »), le plus coûteux d'abord. */
export function aiUsage(raw: unknown): UsageRow[] {
  const by = new Map<string, { calls: number; costUsd: number }>();
  for (const o of rowsOf(raw)) {
    const label = jobLabel(str(o.kind) ?? "");
    const cur = by.get(label) ?? { calls: 0, costUsd: 0 };
    cur.calls += num(o.calls);
    cur.costUsd += num(o.cost_usd);
    by.set(label, cur);
  }
  return [...by.entries()]
    .map(([label, v]) => ({ label, calls: v.calls, costUsd: v.costUsd, avgUsd: v.calls > 0 ? v.costUsd / v.calls : null }))
    .sort((a, b) => b.costUsd - a.costUsd || a.label.localeCompare(b.label));
}

// ---------------------------------------------------------------------------------------------
// Les plus coûteux
// ---------------------------------------------------------------------------------------------
export interface CostlyRow {
  userId: string;
  email: string | null;
  costUsd: number;
  costEurCents: number;
  revenueCents: number;
  marginCents: number;
  /** « loss » : paie, mais coûte plus qu'il ne rapporte ; « free » : ne paie pas (offert, essai). */
  state: "ok" | "loss" | "free";
}

export const COSTLIEST = 5;

/** Les comptes qui coûtent le plus ce mois-ci (`admin_overview() -> ai.cost_ratio_top`, déjà triés). */
export function costliest(raw: unknown, n = COSTLIEST): CostlyRow[] {
  return rowsOf(obj(obj(raw)?.ai)?.cost_ratio_top)
    .flatMap((o) => {
      const userId = str(o.user_id);
      if (!userId) return [];
      const costUsd = num(o.cost_usd);
      const revenueCents = num(o.revenue_cents);
      const margin = marginCents(revenueCents, costUsd);
      const state: CostlyRow["state"] = revenueCents <= 0 ? "free" : margin < 0 ? "loss" : "ok";
      return [{ userId, email: str(o.email), costUsd, costEurCents: usdToEurCents(costUsd), revenueCents, marginCents: margin, state }];
    })
    .slice(0, n);
}

// ---------------------------------------------------------------------------------------------
// Au plafond
// ---------------------------------------------------------------------------------------------
/** À partir de quelle part du plafond un compte apparaît (« proche »). */
export const NEAR_CAP = 0.8;

export interface CapRow {
  userId: string;
  email: string | null;
  costUsd: number;
  capUsd: number;
  /** Part du plafond consommée (1 = au plafond). */
  share: number;
  /** « cap » : règles seules jusqu'au mois prochain ; « near » : à 80 % ou plus. */
  state: "cap" | "near";
}

export function atCap(raw: unknown): CapRow[] {
  return rowsOf(raw)
    .flatMap((o) => {
      const userId = str(o.user_id);
      const capUsd = num(o.cap_usd);
      const costUsd = num(o.cost_usd);
      if (!userId || capUsd <= 0) return [];
      const share = costUsd / capUsd;
      if (share < NEAR_CAP) return [];
      return [{ userId, email: str(o.email), costUsd, capUsd, share, state: share >= 1 ? ("cap" as const) : ("near" as const) }];
    })
    .sort((a, b) => b.share - a.share);
}

// ---------------------------------------------------------------------------------------------
// Échecs du mois
// ---------------------------------------------------------------------------------------------
/** `llm_job.error_kind` (245) en mots. */
export const ERROR_KIND_LABELS: Record<string, string> = {
  network: "Réseau",
  quota: "Quota du fournisseur",
  cap: "Plafond atteint",
  unreadable: "Contenu illisible",
  access: "Accès ou routage",
  interrupted: "Interrompu",
  unknown: "Autre erreur",
};

export function failures(raw: unknown): { rows: { label: string; count: number }[]; total: number } {
  const by = new Map<string, number>();
  for (const [kind, n] of Object.entries(obj(raw) ?? {})) {
    const count = num(n);
    if (count <= 0) continue;
    const label = ERROR_KIND_LABELS[kind] ?? ERROR_KIND_LABELS.unknown;
    by.set(label, (by.get(label) ?? 0) + count);
  }
  // La plus fréquente d'abord ; « Autre erreur », fourre-tout, toujours en dernier.
  const last = (label: string): number => (label === ERROR_KIND_LABELS.unknown ? 1 : 0);
  const rows = [...by.entries()]
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => last(a.label) - last(b.label) || b.count - a.count || a.label.localeCompare(b.label));
  return { rows, total: rows.reduce((s, r) => s + r.count, 0) };
}
