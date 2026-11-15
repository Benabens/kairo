/**
 * Offre et quotas — docs/PRICING-DECISIONS.md (décision de Ben du 09/10/2026 : Pro 9 €/mois ou 79 €/an). Miroir de
 * scraper/scoring/plans.py ; les metadata du produit Stripe `kairo_pro`
 * (subscription.limits) priment sur ces constantes quand elles existent.
 * Une seule offre depuis le paywall (décision de Ben du 19/10/2026) : Pro. Sans abonnement en
 * cours, un compte n'a accès à rien (lib/paywall.ts) et aucun quota.
 * Le propriétaire n'est jamais soumis aux quotas (abonnement Claude, claude-cli).
 */
export type Plan = "pro";

export interface PlanLimits {
  llm_scores_per_day: number;
  deadline_extractions_per_day: number;
  apply_dossiers_per_month: number;
}

/** Quotas de l'abonnement. */
export const LIMITS: PlanLimits = { llm_scores_per_day: 150, deadline_extractions_per_day: 50, apply_dossiers_per_month: 30 };
/** Plafond de dépense API par compte et par mois : un abonné au maximum de ses quotas reste dessous. */
export const SPEND_CAP_USD_PER_MONTH = 4;
/** Pas d'essai gratuit (décision de Ben, 09/10/2026) : l'abonnement est payant dès la souscription. */
export const PRICES = { monthlyEur: 9, yearlyEur: 79 } as const;
/** Un prix Stripe par périodicité, retrouvé par sa lookup_key (jamais par son identifiant). */
export const LOOKUP_KEYS = { monthly: "kairo_pro_monthly", yearly: "kairo_pro_yearly" } as const;
export type BillingInterval = keyof typeof LOOKUP_KEYS;
export const isBillingInterval = (v: unknown): v is BillingInterval => v === "monthly" || v === "yearly";
export const STRIPE_PRODUCT_ID = "kairo_pro";

export function limitsFor(overrides?: Record<string, unknown> | null): PlanLimits {
  const base = { ...LIMITS };
  for (const key of Object.keys(base) as (keyof PlanLimits)[]) {
    const v = overrides?.[key];
    const n = typeof v === "string" ? Number.parseInt(v, 10) : typeof v === "number" ? v : NaN;
    if (Number.isFinite(n)) base[key] = n;
  }
  return base;
}

export function spendCapUsd(overrides?: Record<string, unknown> | null): number {
  const v = overrides?.api_spend_cap_usd_per_month;
  const n = typeof v === "string" ? Number.parseFloat(v) : typeof v === "number" ? v : NaN;
  return Number.isFinite(n) ? n : SPEND_CAP_USD_PER_MONTH;
}

export interface UsageSummary {
  scoresToday: number;
  deadlinesToday: number;
  dossiersMonth: number;
  spendMonthUsd: number;
}

export interface QuotaStatus {
  limits: PlanLimits;
  capUsd: number;
  usage: UsageSummary;
  /** Source unique du « reste aujourd'hui » affiché dans le shell et Réglages. */
  scoresRemaining: number;
  /** Plafond de dépense atteint : scoring par règles seul jusqu'au mois suivant. */
  capReached: boolean;
  /** Quotas du jour / du mois épuisés. */
  exhausted: (keyof PlanLimits)[];
}

export function quotaStatus(usage: UsageSummary, overrides?: Record<string, unknown> | null): QuotaStatus {
  const limits = limitsFor(overrides);
  const capUsd = spendCapUsd(overrides);
  const exhausted: (keyof PlanLimits)[] = [];
  if (usage.scoresToday >= limits.llm_scores_per_day) exhausted.push("llm_scores_per_day");
  if (usage.deadlinesToday >= limits.deadline_extractions_per_day) exhausted.push("deadline_extractions_per_day");
  if (usage.dossiersMonth >= limits.apply_dossiers_per_month) exhausted.push("apply_dossiers_per_month");
  return {
    limits, capUsd, usage,
    scoresRemaining: Math.max(0, limits.llm_scores_per_day - usage.scoresToday),
    capReached: usage.spendMonthUsd >= capUsd,
    exhausted,
  };
}
