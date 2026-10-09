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

export async function createPortalSession(customerId: string, origin: string): Promise<string> {
  portalConfig ??= findPortalConfiguration(stripe()).catch(() => null);
  const configuration = await portalConfig;
  const session = await stripe().billingPortal.sessions.create({
    customer: customerId,
    return_url: `${origin}/reglages`,
    ...(configuration ? { configuration } : {}),
  });
  return session.url;
}

/** Vérifie la signature et reconstruit l'événement (lève si invalide). */
export function constructWebhookEvent(rawBody: string, signature: string): Stripe.Event {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) throw new Error("STRIPE_WEBHOOK_SECRET absente.");
  return stripe().webhooks.constructEvent(rawBody, signature, secret);
}
