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
import { logEvent } from "../log";
import {
  fullyDiscounted,
  intervalLabel,
  mapReading,
  marginCents,
  monthStartSeconds,
  monthlyShareCents,
  rpcReading,
  subscriptionState,
  churnOfMonth,
  mrrCents,
  type Churn,
  type ReadKind,
  type Reading,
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

// ---------------------------------------------------------------------------------------------
// Les lectures des pages, bloc par bloc (admin v3, finition 1). Aucune ne jette : chacune rend ce qu'elle
// a lu, ou dit qu'elle n'a pas pu (`Reading`, admin-core). La page affiche alors la phrase de lecture
// ratée à la place du bloc, et le reste. Même nombre d'appels qu'avant, dans le même ordre.
// ---------------------------------------------------------------------------------------------
/**
 * Un appel gardé, jamais une exception. Une lecture ratée est tracée : le nom de la fonction et le code de
 * l'erreur, ni adresse ni contenu.
 */
async function readRpc(sb: SupabaseClient, fn: string, args?: Record<string, unknown>): Promise<Reading<unknown>> {
  let reading: Reading<unknown> = { kind: "failed" };
  let code: string | null = null;
  try {
    const r = args ? await sb.rpc(fn, args) : await sb.rpc(fn);
    reading = rpcReading(r);
    code = r.error?.code ?? null;
  } catch {
    code = "exception";
  }
  if (reading.kind === "failed") logEvent("warn", "admin.read_failed", { fn, code });
  return reading;
}

/** Une liste lue : `null` (aucune ligne) vaut liste vide. */
function listOf<T>(r: Reading<unknown>): Reading<T[]> {
  return mapReading(r, (v) => (v ?? []) as T[]);
}

export interface AdminMorning {
  /** Le jsonb d'`admin_overview()` (245), lu par `readOverview`. */
  overview: Reading<unknown>;
  accounts: Reading<AccountRow[]>;
  jobs: Reading<JobRow[]>;
}

/**
 * Ce matin : la vue d'ensemble en un appel, plus les deux listes qui donnent un nom aux nombres
 * (paiement refusé, offert qui finit, travail en échec). Un seul aller-retour parallèle, sans Stripe :
 * l'argent vient de la base (miroir du webhook, migration 245).
 */
export async function loadMorning(sb: SupabaseClient): Promise<AdminMorning> {
  const [overview, accounts, jobs] = await Promise.all([loadOverview(sb), readRpc(sb, "admin_accounts"), loadJobs(sb)]);
  return { overview, accounts: listOf<AccountRow>(accounts), jobs };
}

/**
 * La vue d'ensemble (`admin_overview`), UNE fois par rendu : la mise en page (pastilles de la barre) et la
 * page qui la lit (Vue d'ensemble, Argent, IA) partagent le même appel (`cache()` de React, clé = le client
 * du propriétaire, lui-même unique par rendu). La barre n'ajoute donc jamais plus d'un appel à une page.
 * Ratée, elle l'est pour tous ceux qui la lisent : la barre dit « non lu », la page le dit à sa place.
 */
export const loadOverview = cache((sb: SupabaseClient): Promise<Reading<unknown>> => readRpc(sb, "admin_overview"));

/** Les travaux en échec (14 jours) ou bloqués, tous comptes. */
export async function loadJobs(sb: SupabaseClient): Promise<Reading<JobRow[]>> {
  return listOf<JobRow>(await readRpc(sb, "admin_jobs_health"));
}

// ---------------------------------------------------------------------------------------------
// Onglets Argent et IA (admin v2, lot 3) : la vue d'ensemble (245) et le détail de la 247, en
// parallèle. Base sans la 247 : lecture « absente », les sections concernées le disent.
// ---------------------------------------------------------------------------------------------
export interface AdminTab {
  overview: Reading<unknown>;
  /** `admin_money_detail()` ou `admin_ai_detail()` (247) ; absente tant qu'elle n'est pas en base. */
  detail: Reading<unknown>;
}

/** Argent : deux appels, sans Stripe (le détail des paiements se charge à la demande). */
export async function loadMoneyTab(sb: SupabaseClient): Promise<AdminTab> {
  const [overview, detail] = await Promise.all([loadOverview(sb), readRpc(sb, "admin_money_detail")]);
  return { overview, detail };
}

/** IA : trois appels (vue d'ensemble, détail du mois, travaux à reprendre). */
export async function loadAiTab(sb: SupabaseClient): Promise<AdminTab & { jobs: Reading<JobRow[]> }> {
  const [overview, detail, jobs] = await Promise.all([loadOverview(sb), readRpc(sb, "admin_ai_detail"), loadJobs(sb)]);
  return { overview, detail, jobs };
}

// ---------------------------------------------------------------------------------------------
// Admin v2, lot 2 : Comptes (le registre). Sans Stripe : l'argent par compte et la chronologie
// viennent du miroir du webhook (246). Base sans la 246 : revenu « — », chronologie sans les
// mouvements d'abonnement, rien ne casse.
// ---------------------------------------------------------------------------------------------
export interface RegistryData {
  /** Les comptes ; ratée : la page le dit à la place du registre, jamais « aucun compte ». */
  rows: Reading<RegistryRow[]>;
  /** L'argent par compte : lu, absent de cette base (246 non appliquée), ou raté. Sans lui, revenu « — ». */
  money: ReadKind;
}

/** Le registre en un aller-retour parallèle : les comptes et leur argent. */
export async function loadRegistry(sb: SupabaseClient, now = new Date()): Promise<RegistryData> {
  const [accounts, money] = await Promise.all([readRpc(sb, "admin_accounts"), readRpc(sb, "admin_accounts_money")]);
  const byUser = new Map<string, AccountMoney>();
  const moneyRows = money.kind === "read" ? ((money.value ?? []) as {
    user_id: string;
    share_cents: number | string;
    gifted: boolean;
    payment_failed: boolean;
    interval: string | null;
    gift_ends_at: string | null;
  }[]) : [];
  for (const m of moneyRows) {
    byUser.set(m.user_id, {
      shareCents: num(m.share_cents),
      gifted: m.gifted === true,
      paymentFailed: m.payment_failed === true,
      interval: m.interval === "day" || m.interval === "week" || m.interval === "month" || m.interval === "year" ? m.interval : null,
      giftEndsAt: m.gift_ends_at,
    });
  }
  const moneyKnown = money.kind === "read";
  // Un compte sans ligne d'argent n'a pas d'abonnement qui rapporte : 0 €, pas « inconnu ».
  const none: AccountMoney = { shareCents: 0, gifted: false, paymentFailed: false, interval: null, giftEndsAt: null };
  const rows = mapReading(listOf<AccountRow>(accounts), (list) =>
    list.map((a) => registryRow({ ...a, money: moneyKnown ? (byUser.get(a.user_id) ?? none) : null }, now)),
  );
  return { rows, money: money.kind };
}

/**
 * La fiche d'un compte en deux appels parallèles ; `null` s'il n'existe plus. La fiche elle-même illisible
 * jette (le panneau le dit et propose de réessayer) ; les mouvements d'abonnement illisibles ne font pas
 * tomber la fiche : la chronologie le dit sous ses lignes.
 */
export async function loadAccountPanel(sb: SupabaseClient, userId: string, now = new Date()): Promise<AccountPanel | null> {
  const [card, timeline] = await Promise.all([
    sb.rpc("admin_account", { p_user: userId }),
    readRpc(sb, "admin_account_timeline", { p_user: userId }),
  ]);
  if (card.error) throw new Error(card.error.message);
  const panel = accountPanel(card.data as PanelCard | null, mapReading(timeline, (t) => t as PanelTimeline | null), now);
  if (!panel) return null;
  const customer = (card.data as PanelCard).account.stripe_customer_id;
  return { ...panel, stripeUrl: customer && billingEnabled() ? stripeCustomerUrl(customer) : null };
}

// ---------------------------------------------------------------------------------------------
// Admin v2, lot 4 : Santé. Un appel (`admin_health`, 248) ; les travaux à reprendre se lisent dans
// IA depuis l'admin v3. Base sans la 248 → la vue d'ensemble (245, déjà lue par la mise en page), et
// les sections qu'elle ne couvre pas le disent. Aucun appel à Railway : la sentinelle le lit et l'écrit en base.
// ---------------------------------------------------------------------------------------------
export async function loadHealth(sb: SupabaseClient): Promise<Reading<Health>> {
  const raw = await readRpc(sb, "admin_health");
  if (raw.kind === "failed") return raw;
  if (raw.kind === "read" && raw.value !== null) return { kind: "read", value: readHealth(raw.value, null) };
  const overview = await loadOverview(sb);
  if (overview.kind !== "read") return { kind: overview.kind };
  return { kind: "read", value: readHealth(null, (overview.value as { health?: unknown } | null)?.health ?? null) };
}

/** Les échecs par cause, seuls (l'aperçu de « Rejouer les échecs » dans la palette) ; illisibles : l'appelant le dit. */
export async function loadFailures(sb: SupabaseClient): Promise<Health["failed"]> {
  const health = await loadHealth(sb);
  if (health.kind !== "read") throw new Error("admin_health unread");
  return health.value.failed;
}

/** La recherche de la palette : un appel, 8 comptes au plus ; base sans la 248 → aucun. */
export async function searchAccounts(sb: SupabaseClient, query: string): Promise<PaletteAccount[]> {
  if (!searchable(query)) return [];
  const r = await sb.rpc("admin_account_search", { p_query: query.trim().slice(0, 120), p_limit: SEARCH_LIMIT });
  if (rpcReading(r).kind === "missing") return [];
  if (r.error) throw new Error(r.error.message);
  return ((r.data ?? []) as { user_id: string; email: string | null; name: string | null; is_owner: boolean; blocked: boolean }[]).map((a) => ({
    id: a.user_id,
    email: a.email,
    name: a.name,
    isOwner: a.is_owner,
    blocked: a.blocked,
  }));
}
