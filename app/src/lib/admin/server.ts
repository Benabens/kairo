/**
 * Administration (/admin) — accès et lectures côté serveur. Deux verrous : ici, `isOwner()` demandé
 * à la base (404 pour tout autre compte) ; en base, chaque RPC `admin_*` refait la garde
 * (`kairo_private.admin_guard`, migration 241). Le client est TOUJOURS celui du propriétaire, même
 * pendant une vue lecture seule (`viewAs: false`).
 */
import "server-only";
import { notFound } from "next/navigation";
import { cache } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isOwner } from "../owner";
import { supabaseConfigured } from "../supabase-env";
import { createServerSupabase } from "../supabase-server";
import type { SessionUser } from "../user";
import {
  fullyDiscounted,
  intervalLabel,
  marginCents,
  monthStartSeconds,
  monthlyShareCents,
  subscriptionState,
  churnOfMonth,
  mrrCents,
  type Churn,
  type StripeSubscriptionFacts,
  type SubscriptionState,
} from "./admin-core";
import { stripeCustomerUrl, stripeOverview, type StripeOverview } from "./stripe-admin";
import { billingEnabled } from "../billing-server";
import { readHealth, type Health } from "./health";
import { SEARCH_LIMIT, searchable, type PaletteAccount } from "./palette";
import { accountPanel, registryRow, type AccountMoney, type AccountPanel, type PanelCard, type PanelTimeline, type RegistryRow } from "./accounts";

/** Le client du propriétaire, ou `null` (pas de Supabase, autre compte, session absente). Une seule
 *  question à la base par rendu (layout et page la posent tous deux). */
export const ownerClient = cache(async (): Promise<SupabaseClient | null> => {
  if (!supabaseConfigured) return null;
  const sb = await createServerSupabase({ viewAs: false });
  return (await isOwner(sb)) ? sb : null;
});

/** Pour les pages : le client du propriétaire, sinon la page n'existe pas (404). */
export async function adminSupabase(): Promise<SupabaseClient> {
  const sb = await ownerClient();
  if (!sb) notFound();
  return sb;
}

/**
 * Qui est connecté, pour le pied de la barre : lu dans le jeton de la session (signature vérifiée
 * sur place), comme le fait le shell de l'app. Jamais une raison d'échouer : sans nom ni adresse, la
 * barre dit « Compte ».
 */
export async function adminSessionUser(sb: SupabaseClient): Promise<SessionUser> {
  try {
    const { data } = await sb.auth.getClaims();
    const claims = data?.claims as { email?: unknown; user_metadata?: Record<string, unknown> } | undefined;
    const meta = claims?.user_metadata ?? {};
    const raw = meta.full_name ?? meta.name;
    return {
      email: typeof claims?.email === "string" ? claims.email : null,
      name: typeof raw === "string" && raw.trim() !== "" ? raw.trim() : null,
    };
  } catch {
    return { email: null, name: null };
  }
}

export interface AccountRow {
  user_id: string;
  email: string | null;
  is_owner: boolean;
  created_at: string;
  last_sign_in_at: string | null;
  last_seen_at: string | null;
  onboarded_at: string | null;
  source: string | null;
  medium: string | null;
  campaign: string | null;
  ref: string | null;
  plan: string | null;
  status: string;
  subscribed: boolean;
  cancel_at_period_end: boolean;
  current_period_end: string | null;
  trial_end: string | null;
  stripe_customer_id: string | null;
  blocked_at: string | null;
  scored_offers: number;
  applications: number;
  mcp_calls_30d: number;
  ai_cost_month_usd: number;
  ai_cost_total_usd: number;
  jobs_failed_14d: number;
  jobs_stuck: number;
}

export interface Account extends AccountRow {
  state: SubscriptionState;
  /** Formule de l'abonnement Stripe en cours, `null` sans abonnement ou sans Stripe. */
  interval: "mensuel" | "annuel" | null;
  /** Part mensuelle de l'abonnement, remise déduite (centimes d'euro), `null` sans Stripe. */
  revenueMonthCents: number | null;
  /** Encaissé depuis l'inscription (centimes d'euro), `null` sans Stripe. */
  revenueTotalCents: number | null;
  marginMonthCents: number | null;
  marginTotalCents: number | null;
}

export interface Overview {
  accounts: number;
  accounts_this_month: number;
  onboarded: number;
  subscribed: number;
  blocked: number;
  ai_cost_month_usd: number;
  jobs_failed_14d: number;
  jobs_stuck: number;
}

export interface JobRow {
  id: string;
  user_id: string;
  email: string | null;
  kind: string;
  backend: string;
  status: string;
  attempts: number;
  last_error: string | null;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
  run_after: string | null;
  stuck: boolean;
}

export interface AuditRow {
  at: string;
  action: string;
  target_user: string | null;
  email: string | null;
  detail: Record<string, unknown>;
}

/** L'abonnement Stripe qui décrit un client : celui en cours, sinon le plus récent. */
function currentSubscription(subs: StripeSubscriptionFacts[], customerId: string | null): StripeSubscriptionFacts | null {
  if (!customerId) return null;
  const mine = subs.filter((s) => s.customerId === customerId);
  return mine.find((s) => s.endedAt === null) ?? mine.sort((a, b) => b.startedAt - a.startedAt)[0] ?? null;
}

const num = (v: unknown): number => (typeof v === "number" ? v : Number(v ?? 0) || 0);

export function enrich(row: AccountRow, stripe: StripeOverview | null, now: Date): Account {
  const nowS = Math.floor(now.getTime() / 1000);
  const sub = stripe ? currentSubscription(stripe.subscriptions, row.stripe_customer_id) : null;
  const costMonth = num(row.ai_cost_month_usd);
  const costTotal = num(row.ai_cost_total_usd);
  const revenueMonthCents = stripe && !row.is_owner ? (sub ? monthlyShareCents(sub, nowS) : 0) : null;
  const revenueTotalCents = stripe && !row.is_owner ? (row.stripe_customer_id ? stripe.paidByCustomer.get(row.stripe_customer_id) ?? 0 : 0) : null;
  return {
    ...row,
    ai_cost_month_usd: costMonth,
    ai_cost_total_usd: costTotal,
    scored_offers: num(row.scored_offers),
    applications: num(row.applications),
    mcp_calls_30d: num(row.mcp_calls_30d),
    jobs_failed_14d: num(row.jobs_failed_14d),
    jobs_stuck: num(row.jobs_stuck),
    state: subscriptionState({
      status: row.status,
      cancelAtPeriodEnd: row.cancel_at_period_end,
      fullyDiscounted: sub ? fullyDiscounted(sub, nowS) : false,
    }),
    interval: row.is_owner ? null : intervalLabel(sub),
    revenueMonthCents,
    revenueTotalCents,
    marginMonthCents: revenueMonthCents === null ? null : marginCents(revenueMonthCents, costMonth),
    marginTotalCents: revenueTotalCents === null ? null : marginCents(revenueTotalCents, costTotal),
  };
}

export interface AdminHome {
  overview: Overview;
  accounts: Account[];
  jobs: JobRow[];
  audit: AuditRow[];
  money: { mrrCents: number; churn: Churn; paying: number; gifted: number; failing: number } | null;
  /** Stripe illisible (clé absente, panne) : la phrase pour l'écran. */
  stripeNote: string | null;
}

export async function loadAdminHome(sb: SupabaseClient, now = new Date()): Promise<AdminHome> {
  const [overview, accounts, jobs, audit, stripe] = await Promise.all([
    sb.rpc("admin_overview"),
    // Une ligne par compte, tout agrégé en base (PostgREST rend 1 000 lignes au plus : très au-delà
    // du nombre de comptes ; à paginer le jour où il le faudra).
    sb.rpc("admin_accounts"),
    sb.rpc("admin_jobs_health"),
    sb.rpc("admin_audit_recent", { p_limit: 12 }),
    stripeOverview().then(
      (data) => ({ data, error: null as string | null }),
      () => ({ data: null, error: "Stripe n’a pas répondu : revenus, MRR et churn manquent pour l’instant." }),
    ),
  ]);
  for (const r of [overview, accounts, jobs, audit]) if (r.error) throw new Error(r.error.message);
  const rows = ((accounts.data ?? []) as AccountRow[]).map((r) => enrich(r, stripe.data, now));
  const others = rows.filter((a) => !a.is_owner);
  const money = stripe.data
    ? {
        mrrCents: mrrCents(stripe.data.subscriptions, Math.floor(now.getTime() / 1000)),
        churn: churnOfMonth(stripe.data.subscriptions, monthStartSeconds(now)),
        // Payants : prélevés sans incident (résiliation prévue comprise) ; les paiements échoués à part.
        paying: others.filter((a) => a.subscribed && (a.state === "active" || a.state === "cancel_scheduled")).length,
        gifted: others.filter((a) => a.subscribed && a.state === "gifted").length,
        failing: others.filter((a) => a.state === "payment_failed").length,
      }
    : null;
  return {
    overview: overview.data as Overview,
    accounts: rows,
    jobs: (jobs.data ?? []) as JobRow[],
    audit: (audit.data ?? []) as AuditRow[],
    money,
    stripeNote: stripe.error ?? (stripe.data ? null : "Stripe n’est pas configuré ici : revenus, MRR et churn manquent."),
  };
}

export interface AccountDetail {
  account: Account;
  blockReason: string | null;
  stripeSubscriptionId: string | null;
  jobs: (Omit<JobRow, "user_id" | "email">)[];
  costByMonth: { month: string; usd: number; calls: number; input_tokens: number; output_tokens: number }[];
  costByKindMonth: { kind: string; usd: number; calls: number }[];
  mcpDaily: { day: string; calls: number }[];
  audit: { at: string; action: string; detail: Record<string, unknown> }[];
  /** L'abonnement Stripe qui décrit le compte (`null` : aucun, ou Stripe absent). */
  subscription: StripeSubscriptionFacts | null;
  stripeNote: string | null;
}

export async function loadAccount(sb: SupabaseClient, userId: string, now = new Date()): Promise<AccountDetail | null> {
  const res = await sb.rpc("admin_account", { p_user: userId });
  const [stripe] = await Promise.all([
    // Le seul client Stripe de ce compte (aucun : rien à demander).
    stripeOverview((res.data as { account?: AccountRow } | null)?.account?.stripe_customer_id ?? null).then(
      (data) => ({ data, error: null as string | null }),
      () => ({ data: null, error: "Stripe n’a pas répondu : le revenu manque pour l’instant." }),
    ),
  ]);
  if (res.error) throw new Error(res.error.message);
  const d = res.data as {
    account: AccountRow;
    block_reason: string | null;
    stripe_subscription_id: string | null;
    jobs: AccountDetail["jobs"];
    cost_by_month: AccountDetail["costByMonth"];
    cost_by_kind_month: AccountDetail["costByKindMonth"];
    mcp_daily: AccountDetail["mcpDaily"];
    audit: AccountDetail["audit"];
  } | null;
  if (!d) return null;
  return {
    account: enrich(d.account, stripe.data, now),
    blockReason: d.block_reason,
    stripeSubscriptionId: d.stripe_subscription_id,
    jobs: d.jobs ?? [],
    costByMonth: (d.cost_by_month ?? []).map((m) => ({ ...m, usd: num(m.usd), calls: num(m.calls) })),
    costByKindMonth: (d.cost_by_kind_month ?? []).map((k) => ({ ...k, usd: num(k.usd), calls: num(k.calls) })),
    mcpDaily: d.mcp_daily ?? [],
    audit: d.audit ?? [],
    subscription: stripe.data ? currentSubscription(stripe.data.subscriptions, d.account.stripe_customer_id) : null,
    stripeNote: stripe.error ?? (stripe.data ? null : "Stripe n’est pas configuré ici : le revenu manque."),
  };
}

export interface AdminMorning {
  /** Le jsonb d'`admin_overview()` (245), lu par `readOverview`. */
  overview: unknown;
  accounts: AccountRow[];
  jobs: JobRow[];
}

/**
 * Ce matin : la vue d'ensemble en un appel, plus les deux listes qui donnent un nom aux nombres
 * (paiement refusé, offert qui finit, travail en échec). Un seul aller-retour parallèle, sans Stripe :
 * l'argent vient de la base (miroir du webhook, migration 245).
 */
export async function loadMorning(sb: SupabaseClient): Promise<AdminMorning> {
  const [overview, accounts, jobs] = await Promise.all([loadOverview(sb), sb.rpc("admin_accounts"), loadJobs(sb)]);
  if (accounts.error) throw new Error(accounts.error.message);
  return { overview, accounts: (accounts.data ?? []) as AccountRow[], jobs };
}

/** La vue d'ensemble seule (onglets IA et Santé). */
/**
 * La vue d'ensemble (`admin_overview`), UNE fois par rendu : la mise en page (pastilles de la barre) et la
 * page qui la lit (Vue d'ensemble, Argent, IA) partagent le même appel (`cache()` de React, clé = le client
 * du propriétaire, lui-même unique par rendu). La barre n'ajoute donc jamais plus d'un appel à une page.
 */
export const loadOverview = cache(async (sb: SupabaseClient): Promise<unknown> => {
  const r = await sb.rpc("admin_overview");
  if (r.error) throw new Error(r.error.message);
  return r.data;
});

/** Les travaux en échec (14 jours) ou bloqués, tous comptes. */
export async function loadJobs(sb: SupabaseClient): Promise<JobRow[]> {
  const r = await sb.rpc("admin_jobs_health");
  if (r.error) throw new Error(r.error.message);
  return (r.data ?? []) as JobRow[];
}

// ---------------------------------------------------------------------------------------------
// Onglets Argent et IA (admin v2, lot 3) : la vue d'ensemble (245) et le détail de la 247, en
// parallèle. Base sans la 247 (PGRST202) → `null` : les sections concernées le disent.
// ---------------------------------------------------------------------------------------------
async function optionalRpc(sb: SupabaseClient, fn: string): Promise<unknown> {
  const r = await sb.rpc(fn);
  if (r.error?.code === "PGRST202") return null;
  if (r.error) throw new Error(r.error.message);
  return r.data;
}

export interface AdminTab {
  overview: unknown;
  /** `admin_money_detail()` ou `admin_ai_detail()` (247) ; `null` tant qu'elle n'est pas en base. */
  detail: unknown;
}

/** Argent : deux appels, sans Stripe (le détail des paiements se charge à la demande). */
export async function loadMoneyTab(sb: SupabaseClient): Promise<AdminTab> {
  const [overview, detail] = await Promise.all([loadOverview(sb), optionalRpc(sb, "admin_money_detail")]);
  return { overview, detail };
}

/** IA : trois appels (vue d'ensemble, détail du mois, travaux à reprendre). */
export async function loadAiTab(sb: SupabaseClient): Promise<AdminTab & { jobs: JobRow[] }> {
  const [overview, detail, jobs] = await Promise.all([loadOverview(sb), optionalRpc(sb, "admin_ai_detail"), loadJobs(sb)]);
  return { overview, detail, jobs };
}

// ---------------------------------------------------------------------------------------------
// Admin v2, lot 2 : Comptes (le registre). Sans Stripe : l'argent par compte et la chronologie
// viennent du miroir du webhook (246). Base sans la 246 : revenu « — », chronologie sans les
// mouvements d'abonnement, rien ne casse.
// ---------------------------------------------------------------------------------------------
/** La fonction n'existe pas (encore) dans cette base : PostgREST 202, Postgres 42883. */
function missingRpc(error: { code?: string } | null): boolean {
  return error?.code === "PGRST202" || error?.code === "42883";
}

export interface RegistryData {
  rows: RegistryRow[];
  /** `false` : la base n'a pas l'argent par compte (246 non appliquée). */
  moneyKnown: boolean;
}

/** Le registre en un aller-retour parallèle : les comptes, leur argent, le journal. */
export async function loadRegistry(sb: SupabaseClient, now = new Date()): Promise<RegistryData> {
  const [accounts, money] = await Promise.all([sb.rpc("admin_accounts"), sb.rpc("admin_accounts_money")]);
  if (accounts.error) throw new Error(accounts.error.message);
  if (money.error && !missingRpc(money.error)) throw new Error(money.error.message);
  const byUser = new Map<string, AccountMoney>();
  for (const m of (money.data ?? []) as {
    user_id: string;
    share_cents: number | string;
    gifted: boolean;
    payment_failed: boolean;
    interval: string | null;
    gift_ends_at: string | null;
  }[]) {
    byUser.set(m.user_id, {
      shareCents: num(m.share_cents),
      gifted: m.gifted === true,
      paymentFailed: m.payment_failed === true,
      interval: m.interval === "day" || m.interval === "week" || m.interval === "month" || m.interval === "year" ? m.interval : null,
      giftEndsAt: m.gift_ends_at,
    });
  }
  const moneyKnown = !money.error;
  // Un compte sans ligne d'argent n'a pas d'abonnement qui rapporte : 0 €, pas « inconnu ».
  const none: AccountMoney = { shareCents: 0, gifted: false, paymentFailed: false, interval: null, giftEndsAt: null };
  const rows = ((accounts.data ?? []) as AccountRow[]).map((a) =>
    registryRow({ ...a, money: moneyKnown ? (byUser.get(a.user_id) ?? none) : null }, now),
  );
  return { rows, moneyKnown };
}

/** La fiche d'un compte en deux appels parallèles ; `null` s'il n'existe plus. */
export async function loadAccountPanel(sb: SupabaseClient, userId: string, now = new Date()): Promise<AccountPanel | null> {
  const [card, timeline] = await Promise.all([
    sb.rpc("admin_account", { p_user: userId }),
    sb.rpc("admin_account_timeline", { p_user: userId }),
  ]);
  if (card.error) throw new Error(card.error.message);
  if (timeline.error && !missingRpc(timeline.error)) throw new Error(timeline.error.message);
  const panel = accountPanel(card.data as PanelCard | null, timeline.error ? null : (timeline.data as PanelTimeline | null), now);
  if (!panel) return null;
  const customer = (card.data as PanelCard).account.stripe_customer_id;
  return { ...panel, stripeUrl: customer && billingEnabled() ? stripeCustomerUrl(customer) : null };
}

// ---------------------------------------------------------------------------------------------
// Admin v2, lot 4 : Santé. Un appel (`admin_health`, 248) ; les travaux à reprendre se lisent dans
// IA depuis l'admin v3. Base sans la 248 → la vue d'ensemble (245, déjà lue par la mise en page), et
// les sections qu'elle ne couvre pas le disent. Aucun appel à Railway : la sentinelle le lit et l'écrit en base.
// ---------------------------------------------------------------------------------------------
export async function loadHealth(sb: SupabaseClient): Promise<Health> {
  const raw = await optionalRpc(sb, "admin_health");
  if (raw !== null) return readHealth(raw, null);
  const overview = (await loadOverview(sb)) as { health?: unknown } | null;
  return readHealth(null, overview?.health ?? null);
}

/** Les échecs par cause, seuls (l'aperçu de « Rejouer les échecs » dans la palette). */
export async function loadFailures(sb: SupabaseClient): Promise<Health["failed"]> {
  return (await loadHealth(sb)).failed;
}

/** La recherche de la palette : un appel, 8 comptes au plus ; base sans la 248 → aucun. */
export async function searchAccounts(sb: SupabaseClient, query: string): Promise<PaletteAccount[]> {
  if (!searchable(query)) return [];
  const r = await sb.rpc("admin_account_search", { p_query: query.trim().slice(0, 120), p_limit: SEARCH_LIMIT });
  if (r.error && missingRpc(r.error)) return [];
  if (r.error) throw new Error(r.error.message);
  return ((r.data ?? []) as { user_id: string; email: string | null; name: string | null; is_owner: boolean; blocked: boolean }[]).map((a) => ({
    id: a.user_id,
    email: a.email,
    name: a.name,
    isOwner: a.is_owner,
    blocked: a.blocked,
  }));
}
