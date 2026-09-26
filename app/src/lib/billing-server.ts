/**
 * Paiement Stripe — partie serveur. Se désactive proprement sans clés :
 * `billingEnabled()` = STRIPE_SECRET_KEY posée (Ben la colle lui-même dans Vercel),
 * webhook actif seulement avec STRIPE_WEBHOOK_SECRET + BILLING_RPC_SECRET.
 * Mode TEST uniquement tant que la clé est une clé de test.
 */
import "server-only";
import Stripe from "stripe";
import { LOOKUP_KEYS, PRICES } from "./plans";
import { SITE_URL } from "./legal";

export function billingEnabled(): boolean {
  return Boolean(process.env.STRIPE_SECRET_KEY);
}

export function webhookEnabled(): boolean {
  return Boolean(process.env.STRIPE_SECRET_KEY && process.env.STRIPE_WEBHOOK_SECRET && process.env.BILLING_RPC_SECRET);
}

export function isLiveKey(): boolean {
  return (process.env.STRIPE_SECRET_KEY ?? "").startsWith("sk_live_");
}

let client: Stripe | null = null;
export function stripe(): Stripe {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new Error("Stripe non configuré (STRIPE_SECRET_KEY absente).");
  client ??= new Stripe(key);
  return client;
}

/** Id du prix par lookup_key (kairo_pro_monthly / kairo_pro_yearly). */
export async function priceIdFor(interval: "monthly" | "yearly"): Promise<string> {
  const lookupKey = LOOKUP_KEYS[interval];
  const prices = await stripe().prices.list({ lookup_keys: [lookupKey], active: true, limit: 1 });
  const price = prices.data[0];
  if (!price) throw new Error(`Prix Stripe introuvable pour ${lookupKey}.`);
  return price.id;
}

export interface CheckoutInput {
  userId: string;
  email: string;
  customerId: string | null;
  interval: "monthly" | "yearly";
  origin: string;
}

/** Checkout Session (abonnement, essai 7 j, client réutilisé s'il existe). */
export async function createCheckoutSession(input: CheckoutInput): Promise<string> {
  const price = await priceIdFor(input.interval);
  const session = await stripe().checkout.sessions.create({
    mode: "subscription",
    line_items: [{ price, quantity: 1 }],
    client_reference_id: input.userId,
    ...(input.customerId ? { customer: input.customerId } : { customer_email: input.email }),
    subscription_data: {
      trial_period_days: PRICES.trialDays,
      metadata: { user_id: input.userId },
    },
    payment_method_collection: "always",
    allow_promotion_codes: true,
    // CGV : acceptation obligatoire (exécution immédiate = renonciation à la rétractation).
    consent_collection: { terms_of_service: "required" },
    custom_text: {
      terms_of_service_acceptance: {
        message: `J'accepte les [conditions générales](${SITE_URL}/legal/cgv) de Kairo et demande l'exécution immédiate du service (renonciation au droit de rétractation).`,
      },
    },
    success_url: `${input.origin}/reglages?billing=success`,
    cancel_url: `${input.origin}/reglages?billing=cancel`,
    metadata: { user_id: input.userId },
  });
  if (!session.url) throw new Error("Stripe n'a pas renvoyé d'URL de paiement.");
  return session.url;
}

export async function createPortalSession(customerId: string, origin: string): Promise<string> {
  const session = await stripe().billingPortal.sessions.create({
    customer: customerId,
    return_url: `${origin}/reglages`,
  });
  return session.url;
}

/** Vérifie la signature et reconstruit l'événement (lève si invalide). */
export function constructWebhookEvent(rawBody: string, signature: string): Stripe.Event {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) throw new Error("STRIPE_WEBHOOK_SECRET absente.");
  return stripe().webhooks.constructEvent(rawBody, signature, secret);
}
