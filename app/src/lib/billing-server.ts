/**
 * Paiement Stripe — partie serveur. Se désactive proprement sans clés :
 * `billingEnabled()` = STRIPE_SECRET_KEY posée (Ben la colle lui-même dans Vercel),
 * webhook actif seulement avec STRIPE_WEBHOOK_SECRET + BILLING_RPC_SECRET.
 * Le mode (test / live) est celui de la clé ; les prix se retrouvent par lookup_key
 * dans les deux modes (scripts/setup-stripe-live.sh crée ceux du live).
 */
import "server-only";
import Stripe from "stripe";
import { signupOpen } from "./access";
import { billingClosedReason, checkoutParams, type CheckoutInput } from "./billing";
import { LOOKUP_KEYS, type BillingInterval } from "./plans";
import { findPortalConfiguration } from "./stripe-setup";
import { siteUrl } from "./site-url";

export function billingEnabled(): boolean {
  return Boolean(process.env.STRIPE_SECRET_KEY);
}

export function webhookEnabled(): boolean {
  return Boolean(process.env.STRIPE_SECRET_KEY && process.env.STRIPE_WEBHOOK_SECRET && process.env.BILLING_RPC_SECRET);
}

/** Clé secrète ou restreinte du mode live (sk_live_… / rk_live_…). */
export function isLiveKey(): boolean {
  return /^(sk|rk)_live_/.test(process.env.STRIPE_SECRET_KEY ?? "");
}

/** Raison pour laquelle on n'ouvre pas de paiement à un compte, ou `null` (lib/billing.ts). */
export function checkoutClosedReason(): string | null {
  return billingClosedReason({
    key: process.env.STRIPE_SECRET_KEY ?? "",
    signupOpen: signupOpen(),
    allowTestBilling: process.env.KAIRO_ALLOW_TEST_BILLING === "1",
  });
}

let client: Stripe | null = null;
export function stripe(): Stripe {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new Error("Stripe non configuré (STRIPE_SECRET_KEY absente).");
  client ??= new Stripe(key);
  return client;
}

/** Id du prix Pro par lookup_key (kairo_pro_monthly ou kairo_pro_yearly). */
export async function proPriceId(interval: BillingInterval): Promise<string> {
  const lookupKey = LOOKUP_KEYS[interval];
  const prices = await stripe().prices.list({ lookup_keys: [lookupKey], active: true, limit: 1 });
  const price = prices.data[0];
  if (!price) throw new Error(`Prix Stripe introuvable pour ${lookupKey}.`);
  return price.id;
}

export async function createCheckoutSession(input: CheckoutInput): Promise<string> {
  const session = await stripe().checkout.sessions.create(checkoutParams(input, await proPriceId(input.interval), siteUrl()));
  if (!session.url) throw new Error("Stripe n'a pas renvoyé d'URL de paiement.");
  return session.url;
}

/** Portail propre à Kairo (créé par scripts/setup-stripe-live.sh) ; cherché une fois par instance. */
let portalConfig: Promise<string | null> | null = null;

/** `card` : le portail s'ouvre directement sur la mise à jour de la carte (lien de l'e-mail
 * « paiement refusé ») et revient sur Réglages une fois la carte enregistrée. */
export async function createPortalSession(customerId: string, origin: string, opts: { card?: boolean } = {}): Promise<string> {
  portalConfig ??= findPortalConfiguration(stripe()).catch(() => null);
  const configuration = await portalConfig;
  const returnUrl = `${origin}/reglages#abonnement`;
  const session = await stripe().billingPortal.sessions.create({
    customer: customerId,
    return_url: returnUrl,
    ...(configuration ? { configuration } : {}),
    ...(opts.card
      ? { flow_data: { type: "payment_method_update" as const, after_completion: { type: "redirect" as const, redirect: { return_url: returnUrl } } } }
      : {}),
  });
  return session.url;
}

/** Résiliation programmée annulée : l'abonnement repart, sans nouveau paiement d'ici l'échéance.
 * Le webhook (`customer.subscription.updated`) remet `cancel_at_period_end` à faux en base. */
export async function resumeSubscription(subscriptionId: string): Promise<void> {
  const s = stripe();
  const sub = await s.subscriptions.retrieve(subscriptionId);
  if (sub.status === "canceled" || sub.status === "incomplete_expired") throw new Error("Abonnement terminé : il faut se réabonner.");
  // `cancel_at` (date de fin fixée) et `cancel_at_period_end` sont deux façons de résilier : on lève les deux.
  await s.subscriptions.update(subscriptionId, sub.cancel_at && !sub.cancel_at_period_end ? { cancel_at: "" } : { cancel_at_period_end: false });
}

/** Vérifie la signature et reconstruit l'événement (lève si invalide). */
export function constructWebhookEvent(rawBody: string, signature: string): Stripe.Event {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) throw new Error("STRIPE_WEBHOOK_SECRET absente.");
  return stripe().webhooks.constructEvent(rawBody, signature, secret);
}
