/**
 * Offre et quotas — docs/PRICING-DECISIONS.md (décision de Ben du 09/10/2026 : Pro 9 €/mois ou 79 €/an). Miroir de
 * scraper/scoring/plans.py ; les metadata du produit Stripe `kairo_pro`
 * (subscription.limits) priment sur ces constantes quand elles existent.
 * Le propriétaire n'est jamais soumis aux quotas (abonnement Claude, claude-cli).
 */
export type Plan = "free" | "pro";

export interface PlanLimits {
  llm_scores_per_day: number;
  deadline_extractions_per_day: number;
  apply_dossiers_per_month: number;
}

export const LIMITS: Record<Plan, PlanLimits> = {
  free: { llm_scores_per_day: 10, deadline_extractions_per_day: 5, apply_dossiers_per_month: 3 },
  pro: { llm_scores_per_day: 150, deadline_extractions_per_day: 50, apply_dossiers_per_month: 30 },
};
/** Plafond de dépense API par compte et par mois : un compte gratuit ne coûte jamais plus de 0,50 $. */
export const SPEND_CAP_USD_PER_MONTH: Record<Plan, number> = { free: 0.5, pro: 4 };
/** Offre publique : mensuel seul (pas d'annuel au lancement, décision du 06/10/2026). */
/** Pas d'essai gratuit (décision de Ben, 09/10/2026) : l'abonnement est payant dès la souscription. */
export const PRICES = { monthlyEur: 9, yearlyEur: 79 } as const;
/** Un prix Stripe par périodicité, retrouvé par sa lookup_key (jamais par son identifiant). */
export const LOOKUP_KEYS = { monthly: "kairo_pro_monthly", yearly: "kairo_pro_yearly" } as const;
export type BillingInterval = keyof typeof LOOKUP_KEYS;
export const isBillingInterval = (v: unknown): v is BillingInterval => v === "monthly" || v === "yearly";
export const STRIPE_PRODUCT_ID = "kairo_pro";

export function limitsFor(plan: Plan, overrides?: Record<string, unknown> | null): PlanLimits {
  const base = { ...LIMITS[plan] };
  for (const key of Object.keys(base) as (keyof PlanLimits)[]) {
    const v = overrides?.[key];
    const n = typeof v === "string" ? Number.parseInt(v, 10) : typeof v === "number" ? v : NaN;
    if (Number.isFinite(n)) base[key] = n;
  }
  return base;
}

export function spendCapUsd(plan: Plan, overrides?: Record<string, unknown> | null): number {
  const v = overrides?.api_spend_cap_usd_per_month;
  const n = typeof v === "string" ? Number.parseFloat(v) : typeof v === "number" ? v : NaN;
  return Number.isFinite(n) ? n : SPEND_CAP_USD_PER_MONTH[plan];
}

export interface UsageSummary {
  scoresToday: number;
  deadlinesToday: number;
  dossiersMonth: number;
  spendMonthUsd: number;
}

export interface QuotaStatus {
  plan: Plan;
  limits: PlanLimits;
  capUsd: number;
  usage: UsageSummary;
  /** Plafond de dépense atteint : scoring par règles seul jusqu'au mois suivant. */
  capReached: boolean;
  /** Quotas du jour / du mois épuisés. */
  exhausted: (keyof PlanLimits)[];
}

export function quotaStatus(plan: Plan, usage: UsageSummary, overrides?: Record<string, unknown> | null): QuotaStatus {
  const limits = limitsFor(plan, overrides);
  const capUsd = spendCapUsd(plan, overrides);
  const exhausted: (keyof PlanLimits)[] = [];
  if (usage.scoresToday >= limits.llm_scores_per_day) exhausted.push("llm_scores_per_day");
  if (usage.deadlinesToday >= limits.deadline_extractions_per_day) exhausted.push("deadline_extractions_per_day");
  if (usage.dossiersMonth >= limits.apply_dossiers_per_month) exhausted.push("apply_dossiers_per_month");
  return { plan, limits, capUsd, usage, capReached: usage.spendMonthUsd >= capUsd, exhausted };
}
