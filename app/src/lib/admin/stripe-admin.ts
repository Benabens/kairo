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
import { addMonths, GIFT_EXTENDS, type GiftMode, type GiftMonths, type StripeItem, type StripeSubscriptionFacts } from "./admin-core";
import { PAYMENTS_SINCE, type DatedCents } from "./money";

/** Encaissements lus depuis l'ouverture des paiements de Kairo (aucune facture Kairo avant). */
const PAID_SINCE = Math.floor(Date.parse(`${PAYMENTS_SINCE}T00:00:00Z`) / 1000);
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
}

export interface GiftResult {
  mode: GiftMode;
  /** Jusqu'à quand l'accès est offert (secondes), quand Stripe le dit. */
  until: number | null;
}

/** L'abonnement Kairo encore en cours de ce client, lu chez Stripe (la base attend le webhook). */
async function liveSubscription(customerId: string): Promise<Stripe.Subscription | null> {
  const list = await stripe().subscriptions.list({ customer: customerId, status: "all", limit: 20 });
  return list.data.find((s) => sellsKairo(s) && GIFT_EXTENDS.has(s.status)) ?? null;
}

/**
 * Offre `months` mois au compte (CONTEXT.md « Mois offerts ») : jamais un prélèvement que la
 * personne n'a pas choisi, et ses remises restent. Le webhook recopie ensuite l'abonnement en base.
 *  - un abonnement en cours (mensuel ou annuel, payé ou déjà offert) : son échéance est repoussée
 *    (`trial_end`, depuis la fin de ce qui est déjà payé) ; le prix, remises comprises, reprend après ;
 *  - aucun : un abonnement offert, qui s'arrête à son terme (`cancel_at`) même si une carte est
 *    restée chez Stripe ; jamais compté dans le MRR (`metadata.gift`).
 * Deux envois simultanés n'en font qu'un (clés d'idempotence) ; un second envoi ensuite prolonge le
 * même abonnement, jamais un deuxième.
 */
export async function giftMonthsTo(target: GiftTarget, months: GiftMonths, now = new Date()): Promise<GiftResult> {
  const nowS = Math.floor(now.getTime() / 1000);
  const once = (what: string) => ({ idempotencyKey: `kairo-gift:${target.userId}:${what}:${months}:${Math.floor(nowS / 60)}` });
  const customer =
    target.stripeCustomerId ??
    (
      await stripe().customers.create(
        { email: target.email, metadata: { app: STRIPE_APP_TAG, user_id: target.userId } },
        { idempotencyKey: `kairo-gift-customer:${target.userId}` },
      )
    ).id;

  const current = await liveSubscription(customer);
  if (current) {
    const from = Math.max(current.trial_end ?? 0, current.items?.data?.[0]?.current_period_end ?? 0, nowS);
    const until = addMonths(from, months);
    const gift = current.metadata?.gift === "admin";
    await stripe().subscriptions.update(
      current.id,
      // Un abonnement offert le reste : il s'arrête toujours à la fin des mois offerts.
      { trial_end: until, proration_behavior: "none", ...(gift ? { cancel_at: until } : {}) },
      once(`extend:${current.id}`),
    );
    return { mode: "extend", until };
  }

  const until = addMonths(nowS, months);
  await stripe().subscriptions.create(
    {
      customer,
      items: [{ price: await proPriceId("monthly") }],
      trial_end: until,
      trial_settings: { end_behavior: { missing_payment_method: "cancel" } },
      cancel_at: until,
      metadata: { app: STRIPE_APP_TAG, user_id: target.userId, gift: "admin" },
    },
    once("trial"),
  );
  return { mode: "trial", until };
}

/**
 * « Détail des paiements » (onglet Argent, chargé à la demande) : les factures Kairo payées depuis
 * l'ouverture et les remboursements qui s'y rattachent (par le paiement de la facture). `null` sans
 * clé Stripe. Lecture seule.
 */
export async function stripePayments(): Promise<{ paid: DatedCents[]; refunds: DatedCents[] } | null> {
  if (!billingEnabled()) return null;
  const kairoSubs = new Set<string>();
  for await (const sub of stripe().subscriptions.list({ status: "all", limit: 100 })) {
    if (sellsKairo(sub)) kairoSubs.add(sub.id);
  }
  const paid: DatedCents[] = [];
  const intents = new Set<string>();
  let seen = 0;
  for await (const invoice of stripe().invoices.list({ status: "paid", limit: 100, created: { gte: PAID_SINCE }, expand: ["data.payments"] })) {
    if (++seen > MAX_INVOICES) break;
    if (invoice.currency !== "eur" || !invoice.amount_paid) continue;
    const parent = invoice.parent as { subscription_details?: { subscription?: Ref } | null } | null | undefined;
    const subId = idOf(parent?.subscription_details?.subscription);
    if (!subId || !kairoSubs.has(subId)) continue;
    paid.push({ at: invoice.status_transitions?.paid_at ?? invoice.created, cents: invoice.amount_paid });
    for (const p of invoice.payments?.data ?? []) {
      const pi = idOf(p.payment?.payment_intent as Ref);
      if (pi) intents.add(pi);
    }
  }
  const refunds: DatedCents[] = [];
  for await (const refund of stripe().refunds.list({ limit: 100, created: { gte: PAID_SINCE } })) {
    if (refund.currency !== "eur" || refund.status !== "succeeded") continue;
    const pi = idOf(refund.payment_intent as Ref);
    if (pi && intents.has(pi)) refunds.push({ at: refund.created, cents: refund.amount });
  }
  return { paid, refunds };
}
