/**
 * Administration (/admin) — ce que Stripe dit des comptes : abonnements Kairo (part mensuelle, MRR,
 * churn), encaissements réels par client, et « Offrir des mois ». Le compte Stripe n'est pas à
 * Kairo seul : un abonnement compte s'il porte la marque `app=kairo` ou le produit Kairo, comme au
 * webhook (lib/billing.ts). Appelé seulement depuis /admin, après la garde du propriétaire.
 */
import "server-only";
import type Stripe from "stripe";
import { STRIPE_APP_TAG } from "../billing";
import { billingEnabled, isLiveKey, proPriceId, stripe } from "../billing-server";
import { STRIPE_PRODUCT_ID } from "../plans";
import { addMonths, giftMode, type GiftMode, type GiftMonths, type StripeItem, type StripeSubscriptionFacts } from "./admin-core";

/** Encaissements lus depuis l'ouverture des paiements de Kairo (aucune facture Kairo avant). */
const PAID_SINCE = Math.floor(Date.UTC(2026, 9, 1) / 1000);
const MAX_INVOICES = 3000;

type Ref = string | { id: string } | null | undefined;
const idOf = (ref: Ref): string | null => (!ref ? null : typeof ref === "string" ? ref : ref.id);

function sellsKairo(sub: Stripe.Subscription): boolean {
  if (sub.metadata?.app === STRIPE_APP_TAG) return true;
  return (sub.items?.data ?? []).some((i) => idOf(i.price?.product as Ref) === STRIPE_PRODUCT_ID);
}

const couponCache = new Map<string, Stripe.Coupon | null>();

async function couponOf(ref: string | Stripe.Coupon | null | undefined): Promise<Stripe.Coupon | null> {
  if (!ref) return null;
  if (typeof ref !== "string") return ref;
  if (!couponCache.has(ref)) couponCache.set(ref, await stripe().coupons.retrieve(ref).catch(() => null));
  return couponCache.get(ref) ?? null;
}

const INTERVALS = ["day", "week", "month", "year"] as const;
function intervalOf(raw: string | null | undefined): StripeItem["interval"] {
  return (INTERVALS as readonly string[]).includes(raw ?? "") ? (raw as StripeItem["interval"]) : "month";
}

async function factsOf(sub: Stripe.Subscription): Promise<StripeSubscriptionFacts> {
  let percentOff: number | null = null;
  let amountOffCents: number | null = null;
  let discountEnd: number | null = null;
  const discount = (sub.discounts ?? []).find((d): d is Stripe.Discount => typeof d !== "string");
  if (discount) {
    const coupon = await couponOf(discount.source?.coupon);
    percentOff = coupon?.percent_off ?? null;
    amountOffCents = coupon?.amount_off ?? null;
    discountEnd = discount.end ?? null;
  }
  return {
    id: sub.id,
    customerId: idOf(sub.customer as Ref) ?? "",
    userId: sub.metadata?.user_id ?? null,
    status: sub.status,
    startedAt: sub.start_date,
    endedAt: sub.ended_at ?? null,
    items: (sub.items?.data ?? []).map((i) => ({
      unitAmountCents: i.price?.unit_amount ?? 0,
      quantity: i.quantity ?? 1,
      interval: intervalOf(i.price?.recurring?.interval),
      intervalCount: i.price?.recurring?.interval_count ?? 1,
    })),
    percentOff,
    amountOffCents,
    discountEnd,
    adminGift: sub.metadata?.gift === "admin",
  };
}

export interface StripeOverview {
  subscriptions: StripeSubscriptionFacts[];
  /** Encaissé par client Stripe depuis l'ouverture, en centimes d'euro. */
  paidByCustomer: Map<string, number>;
}

/** Les abonnements Kairo et les factures payées (de tous les clients, ou d'un seul). `null` sans clé
 *  Stripe (local, CI). */
export async function stripeOverview(customer?: string | null): Promise<StripeOverview | null> {
  if (!billingEnabled()) return null;
  if (customer === null) return { subscriptions: [], paidByCustomer: new Map() };
  const only = customer ? { customer } : {};
  const subscriptions: StripeSubscriptionFacts[] = [];
  const kairoSubs = new Set<string>();
  for await (const sub of stripe().subscriptions.list({ status: "all", limit: 100, expand: ["data.discounts"], ...only })) {
    if (!sellsKairo(sub)) continue;
    kairoSubs.add(sub.id);
    subscriptions.push(await factsOf(sub));
  }
  const paidByCustomer = new Map<string, number>();
  let seen = 0;
  for await (const invoice of stripe().invoices.list({ status: "paid", limit: 100, created: { gte: PAID_SINCE }, ...only })) {
    if (++seen > MAX_INVOICES) break;
    if (invoice.currency !== "eur" || !invoice.amount_paid) continue;
    const parent = invoice.parent as { subscription_details?: { subscription?: Ref } | null } | null | undefined;
    const subId = idOf(parent?.subscription_details?.subscription);
    if (!subId || !kairoSubs.has(subId)) continue;
    const customer = idOf(invoice.customer as Ref);
    if (customer) paidByCustomer.set(customer, (paidByCustomer.get(customer) ?? 0) + invoice.amount_paid);
  }
  return { subscriptions, paidByCustomer };
}

/** L'adresse du client dans le tableau de bord Stripe (mode de la clé). */
export function stripeCustomerUrl(customerId: string): string {
  return `https://dashboard.stripe.com/${isLiveKey() ? "" : "test/"}customers/${encodeURIComponent(customerId)}`;
}

export interface GiftTarget {
  userId: string;
  email: string;
  stripeCustomerId: string | null;
  stripeSubscriptionId: string | null;
}

export interface GiftResult {
  mode: GiftMode;
  /** Jusqu'à quand l'accès est offert (secondes), quand Stripe le dit. */
  until: number | null;
}

async function giftCoupon(months: GiftMonths): Promise<string> {
  const id = `kairo-gift-${months}m`;
  const existing = await stripe().coupons.retrieve(id).catch(() => null);
  if (existing && existing.valid) return id;
  const coupon = await stripe().coupons.create({
    id,
    percent_off: 100,
    duration: "repeating",
    duration_in_months: months,
    name: `Kairo · ${months} mois offert${months > 1 ? "s" : ""}`,
    metadata: { app: STRIPE_APP_TAG, kind: "admin_gift" },
  });
  return coupon.id;
}

/**
 * Offre `months` mois au compte (CONTEXT.md « Mois offerts ») : jamais un prélèvement que la
 * personne n'a pas choisi. Le webhook recopie ensuite l'abonnement en base, comme pour un paiement.
 */
export async function giftMonthsTo(target: GiftTarget, months: GiftMonths, now = new Date()): Promise<GiftResult> {
  const nowS = Math.floor(now.getTime() / 1000);
  let current: Stripe.Subscription | null = null;
  if (target.stripeSubscriptionId) {
    current = await stripe().subscriptions.retrieve(target.stripeSubscriptionId, { expand: ["discounts"] }).catch(() => null);
    if (current && !sellsKairo(current)) current = null;
  }
  const mode = giftMode(current ? await factsOf(current) : null);

  if (current && mode === "coupon") {
    await stripe().subscriptions.update(current.id, { discounts: [{ coupon: await giftCoupon(months) }] });
    const periodEnd = current.items?.data?.[0]?.current_period_end ?? nowS;
    return { mode, until: addMonths(periodEnd, months) };
  }
  if (current && mode === "extend") {
    // L'échéance part de la fin de ce qui est déjà payé (ou offert) : rien n'est perdu.
    const from = Math.max(current.trial_end ?? 0, current.items?.data?.[0]?.current_period_end ?? 0, nowS);
    const until = addMonths(from, months);
    await stripe().subscriptions.update(current.id, { trial_end: until, proration_behavior: "none" });
    return { mode, until };
  }

  const customer =
    target.stripeCustomerId ??
    (
      await stripe().customers.create({
        email: target.email,
        metadata: { app: STRIPE_APP_TAG, user_id: target.userId },
      })
    ).id;
  const until = addMonths(nowS, months);
  await stripe().subscriptions.create({
    customer,
    items: [{ price: await proPriceId("monthly") }],
    trial_end: until,
    // Sans carte enregistrée à la fin des mois offerts : l'abonnement s'arrête, aucun prélèvement.
    trial_settings: { end_behavior: { missing_payment_method: "cancel" } },
    metadata: { app: STRIPE_APP_TAG, user_id: target.userId, gift: "admin" },
  });
  return { mode: "trial", until };
}
