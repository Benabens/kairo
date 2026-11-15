/**
 * Paiement Stripe — partie PURE (testable sans réseau) : interprétation des
 * événements webhook en mise à jour de `subscription`. La partie serveur
 * (client Stripe, RPC) vit dans billing-server.ts.
 */
import type Stripe from "stripe";
import { checkoutConsentText } from "./legal";
import { PAYWALL_PATH } from "./paywall";
import { STRIPE_PRODUCT_ID, type BillingInterval, type Plan } from "./plans";

/**
 * Marque posée sur tout ce que Kairo crée chez Stripe (session, abonnement). Le compte
 * Stripe sert aussi d'autres produits, et un webhook reçoit les événements de TOUT le
 * compte : un événement qui ne porte ni cette marque ni le produit Kairo n'est pas à nous.
 */
export const STRIPE_APP_TAG = "kairo";

export const HANDLED_EVENTS = [
  "checkout.session.completed",
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "invoice.paid",
  "invoice.payment_failed",
] as const;
export type HandledEvent = (typeof HANDLED_EVENTS)[number];

export interface SubscriptionUpdate {
  eventId: string;
  eventType: string;
  /** Compte Kairo, tel que Kairo l'a écrit chez Stripe — jamais déduit d'une adresse. */
  userId: string | null;
  /** Adresse du payeur : sert à l'e-mail de confirmation, jamais à retrouver un compte. */
  email: string | null;
  customerId: string | null;
  subscriptionId: string | null;
  plan: Plan | null;
  status: string | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean | null;
  cancelAt: string | null;
  trialEnd: string | null;
  limits: Record<string, string> | null;
}

function iso(ts: number | null | undefined): string | null {
  return typeof ts === "number" ? new Date(ts * 1000).toISOString() : null;
}

function idOf(ref: string | { id: string } | null | undefined): string | null {
  if (!ref) return null;
  return typeof ref === "string" ? ref : ref.id;
}

/** Limites lues dans les metadata du produit (kairo_pro) quand Stripe les envoie. */
function limitsOf(sub: Stripe.Subscription): Record<string, string> | null {
  const item = sub.items?.data?.[0];
  const product = item?.price?.product;
  const meta = product && typeof product === "object" && "metadata" in product ? product.metadata : null;
  return meta && Object.keys(meta).length ? { ...meta } : null;
}

const tagged = (meta: Stripe.Metadata | null | undefined): boolean => meta?.app === STRIPE_APP_TAG;

/** Un des articles porte-t-il le produit Kairo ? (abonnements créés avant la marque `app`) */
function sellsKairo(products: (string | { id: string } | null | undefined)[]): boolean {
  return products.some((p) => idOf(p) === STRIPE_PRODUCT_ID);
}

/**
 * Événement Stripe → mise à jour à appliquer (null = événement ignoré).
 *
 * Trois règles, toutes nées du fait que le compte Stripe n'est pas à Kairo seul :
 *  - un événement d'un autre produit est ignoré (marque `app` ou produit Kairo, sinon rien) ;
 *  - le compte vient de ce que Kairo a écrit lui-même (client_reference_id, metadata.user_id) :
 *    aucune adresse e-mail ne donne un abonnement à un compte ;
 *  - seul l'ABONNEMENT dit le plan et le statut. La session de paiement et les factures ne
 *    portent que des identifiants : arrivées en retard, elles ne peuvent ni rétrograder un
 *    compte qui paie ni réactiver un abonnement résilié.
 */
export function applyStripeEvent(event: Stripe.Event): SubscriptionUpdate | null {
  if (!(HANDLED_EVENTS as readonly string[]).includes(event.type)) return null;
  const base = {
    eventId: event.id,
    eventType: event.type,
    userId: null as string | null,
    email: null as string | null,
    customerId: null as string | null,
    subscriptionId: null as string | null,
    plan: null as Plan | null,
    status: null as string | null,
    currentPeriodEnd: null as string | null,
    cancelAtPeriodEnd: null as boolean | null,
    cancelAt: null as string | null,
    trialEnd: null as string | null,
    limits: null as Record<string, string> | null,
  };
  switch (event.type) {
    case "checkout.session.completed": {
      const s = event.data.object;
      if (!tagged(s.metadata) || s.status !== "complete") return null;
      return {
        ...base,
        userId: s.client_reference_id ?? s.metadata?.user_id ?? null,
        email: s.customer_details?.email ?? s.customer_email ?? null,
        customerId: idOf(s.customer),
        subscriptionId: idOf(s.subscription),
      };
    }
    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted": {
      const sub = event.data.object;
      if (!tagged(sub.metadata) && !sellsKairo((sub.items?.data ?? []).map((i) => i.price?.product))) return null;
      const status = event.type === "customer.subscription.deleted" ? "canceled" : sub.status;
      const periodEnd = sub.items?.data?.[0]?.current_period_end ?? null;
      return {
        ...base,
        userId: sub.metadata?.user_id ?? null,
        customerId: idOf(sub.customer),
        subscriptionId: sub.id,
        // Un abonnement de Kairo est toujours un abonnement Pro : c'est son STATUT (et sa fin de
        // période) qui dit s'il ouvre l'accès — lib/paywall.ts, `subscriptionRunning`.
        plan: "pro",
        status,
        currentPeriodEnd: iso(periodEnd),
        cancelAtPeriodEnd: sub.cancel_at_period_end,
        cancelAt: iso(sub.cancel_at),
        trialEnd: iso(sub.trial_end),
        limits: limitsOf(sub),
      };
    }
    case "invoice.paid":
    case "invoice.payment_failed": {
      const inv = event.data.object;
      const details = inv.parent?.subscription_details ?? null;
      const products = (inv.lines?.data ?? []).map((l) => l.pricing?.price_details?.product);
      if (!tagged(details?.metadata) && !sellsKairo(products)) return null;
      // Journalisée et rattachée, sans toucher au plan : `customer.subscription.updated`
      // porte déjà « active » / « past_due ». Stripe ne garantit PAS l'ordre de livraison :
      // moins il y a d'événements qui écrivent le statut, moins un retardataire peut l'abîmer
      // (deux événements d'abonnement croisés restent possibles : docs/OPENING-CHECKLIST.md § 7).
      return {
        ...base,
        userId: details?.metadata?.user_id ?? null,
        customerId: idOf(inv.customer),
        subscriptionId: idOf(details?.subscription ?? null),
      };
    }
    default:
      return null;
  }
}

/**
 * Pourquoi le paiement n'est PAS proposé aux comptes — `null` = il l'est.
 * Un seul cas : une clé de TEST alors que les inscriptions sont ouvertes — la carte 4242
 * donnerait le plan Pro à n'importe qui (banc d'essai local : `KAIRO_ALLOW_TEST_BILLING=1`).
 * Avec une clé LIVE, la vente est ouverte : décision de Ben du 09/10/2026, le SIRET et le
 * médiateur de la consommation, encore en cours, ne la conditionnent plus (ce qui reste à
 * publier se lit dans `sellingBlockers`, lib/legal.ts, et dans /api/billing/diag).
 * Les abonnés existants gardent le portail dans tous les cas.
 */
export function billingClosedReason(input: { key: string; signupOpen: boolean; allowTestBilling: boolean }): string | null {
  if (!input.key) return "Stripe non configuré";
  if (/^(sk|rk)_live_/.test(input.key)) return null;
  return input.signupOpen && !input.allowTestBilling ? "clé Stripe de test alors que les inscriptions sont ouvertes" : null;
}

export interface CheckoutInput {
  userId: string;
  email: string;
  customerId: string | null;
  /** Périodicité choisie : un prélèvement par mois, ou par an. */
  interval: BillingInterval;
  origin: string;
}

/**
 * Paramètres de la Checkout Session (pur, testé) : abonnement Pro mensuel ou annuel, payant dès la
 * souscription (pas d'essai gratuit), client réutilisé, case CGV obligatoire.
 */
export function checkoutParams(input: CheckoutInput, price: string, site: string): Stripe.Checkout.SessionCreateParams {
  return {
    mode: "subscription",
    line_items: [{ price, quantity: 1 }],
    client_reference_id: input.userId,
    ...(input.customerId ? { customer: input.customerId } : { customer_email: input.email }),
    // Pas de période d'essai : le premier prélèvement a lieu à la souscription.
    subscription_data: { metadata: { app: STRIPE_APP_TAG, user_id: input.userId } },
    payment_method_collection: "always",
    allow_promotion_codes: true,
    // Case obligatoire : CGV + CGU, exécution immédiate, renonciation à la rétractation.
    // Stripe garde la preuve (session.consent.terms_of_service = "accepted").
    consent_collection: { terms_of_service: "required" },
    custom_text: { terms_of_service_acceptance: { message: checkoutConsentText(site) } },
    locale: "fr",
    // Retour : la page d'abonnement (ouverte sans abonnement), qui attend le webhook puis ouvre Kairo.
    success_url: `${input.origin}${PAYWALL_PATH}?billing=success`,
    cancel_url: `${input.origin}${PAYWALL_PATH}?billing=cancel`,
    // `interval` : relu par le webhook pour l'e-mail de confirmation (montant et rythme).
    metadata: { app: STRIPE_APP_TAG, user_id: input.userId, interval: input.interval },
  };
}
