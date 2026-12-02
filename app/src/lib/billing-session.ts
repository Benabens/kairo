/**
 * Identité de facturation de la session courante (RSC, routes, actions) :
 * id + email des claims JWT, drapeau propriétaire (demandé à la base, jamais déduit d'une
 * adresse ; jamais facturé, jamais sdk), ligne `subscription` (RLS). Aucun appel Stripe ici.
 */
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isOwner } from "./owner";
import { subscriptionRunning } from "./paywall";
import { quotaStatus, type QuotaStatus } from "./plans";

export interface BillingIdentity {
  userId: string;
  email: string;
  owner: boolean;
}

export async function billingIdentity(sb: SupabaseClient): Promise<BillingIdentity | null> {
  const { data, error } = await sb.auth.getClaims();
  if (error || !data?.claims) return null;
  const claims = data.claims as { sub?: string; email?: string };
  if (!claims.sub || !claims.email) return null;
  return { userId: claims.sub, email: claims.email.toLowerCase(), owner: await isOwner(sb) };
}

export interface SubscriptionRow {
  /** Abonnement en cours (lib/paywall.ts, même règle que la base) : seul plan de Kairo. */
  subscribed: boolean;
  status: string;
  stripeCustomerId: string | null;
  stripeSubscriptionId: string | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  cancelAt: string | null;
  trialEnd: string | null;
  limits: Record<string, unknown> | null;
}

/**
 * Ligne `subscription` du compte. `strict` : une lecture en échec lève au lieu de valoir
 * « jamais abonné » — indispensable avant d'ouvrir un paiement (sinon : second client
 * Stripe, second abonnement).
 */
export async function subscriptionOf(
  sb: SupabaseClient,
  userId: string,
  { strict = false }: { strict?: boolean } = {},
): Promise<SubscriptionRow> {
  let { data, error } = await sb
    .from("subscription")
    .select("plan,status,stripe_customer_id,stripe_subscription_id,current_period_end,trial_end,limits,cancel_at_period_end,cancel_at")
    .eq("user_id", userId)
    .maybeSingle();
  if (error && /cancel_at/.test(error.message)) {
    ({ data, error } = await sb
      .from("subscription")
      .select("plan,status,stripe_customer_id,stripe_subscription_id,current_period_end,trial_end,limits")
      .eq("user_id", userId)
      .maybeSingle());
  }
  if (error && strict) throw new Error(`abonnement illisible : ${error.message}`);
  const running = subscriptionRunning(
    data ? { plan: data.plan ?? null, status: data.status ?? null, currentPeriodEnd: data.current_period_end ?? null } : null,
  );
  return {
    subscribed: running,
    status: data?.status ?? "none",
    stripeCustomerId: data?.stripe_customer_id ?? null,
    stripeSubscriptionId: data?.stripe_subscription_id ?? null,
    currentPeriodEnd: data?.current_period_end ?? null,
    cancelAtPeriodEnd: data?.cancel_at_period_end === true,
    cancelAt: data?.cancel_at ?? null,
    trialEnd: data?.trial_end ?? null,
    // Les limites Stripe ne valent que pour un abonnement en cours.
    limits: running ? ((data?.limits as Record<string, unknown> | null) ?? null) : null,
  };
}

/** Consommation du jour / du mois lue dans llm_usage (jobs facturés seulement). */
export async function quotaOf(sb: SupabaseClient, userId: string, sub: SubscriptionRow): Promise<QuotaStatus> {
  const now = new Date();
  const day = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())).toISOString();
  const month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
  const { data } = await sb
    .from("llm_usage")
    .select("kind,items,cost_usd,created_at")
    .eq("user_id", userId)
    .gte("created_at", month);
  const rows = (data ?? []) as { kind: string; items: number; cost_usd: number; created_at: string }[];
  const today = rows.filter((r) => r.created_at >= day);
  const sum = (list: typeof rows, kinds: string[]) =>
    list.filter((r) => kinds.includes(r.kind)).reduce((n, r) => n + (r.items ?? 0), 0);
  return quotaStatus(
    {
      scoresToday: sum(today, ["score", "rescore"]),
      deadlinesToday: sum(today, ["deadlines", "requirements"]),
      // Dossiers préparés + candidatures aidées par l'IA de l'ancien copilote, retiré le 02/12 (`items` = 1 à la première
      // tâche payée d'une candidature dans le mois, 0 ensuite : scraper/copilot_worker.py).
      dossiersMonth: sum(rows, ["apply_plan", "copilot"]),
      spendMonthUsd: rows.reduce((n, r) => n + Number(r.cost_usd ?? 0), 0),
    },
    sub.limits,
  );
}
