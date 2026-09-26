/**
 * Paiement Stripe — partie PURE (testable sans réseau) : interprétation des
 * événements webhook en mise à jour de `subscription`. La partie serveur
 * (client Stripe, RPC) vit dans billing-server.ts.
 */
import type Stripe from "stripe";
import type { Plan } from "./plans";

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
  userId: string | null;
  /** Email de secours quand l'événement ne porte pas l'id utilisateur. */
  email: string | null;
  customerId: string | null;
  subscriptionId: string | null;
  plan: Plan | null;
  status: string | null;
  currentPeriodEnd: string | null;
  trialEnd: string | null;
  limits: Record<string, string> | null;
}

const ACTIVE = new Set(["active", "trialing", "past_due"]);

function iso(ts: number | null | undefined): string | null {
  return typeof ts === "number" ? new Date(ts * 1000).toISOString() : null;
}

function idOf(ref: string | { id: string } | null | undefined): string | null {
  if (!ref) return null;
  return typeof ref === "string" ? ref : ref.id;
}

function planFromStatus(status: string | null | undefined): Plan {
  return status && ACTIVE.has(status) ? "pro" : "free";
}

/** Limites lues dans les metadata du produit (kairo_pro) quand Stripe les envoie. */
function limitsOf(sub: Stripe.Subscription): Record<string, string> | null {
  const item = sub.items?.data?.[0];
  const product = item?.price?.product;
  const meta = product && typeof product === "object" && "metadata" in product ? product.metadata : null;
  return meta && Object.keys(meta).length ? { ...meta } : null;
}

/** Événement Stripe → mise à jour à appliquer (null = événement ignoré). */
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
    trialEnd: null as string | null,
    limits: null as Record<string, string> | null,
  };
  switch (event.type) {
    case "checkout.session.completed": {
      const s = event.data.object;
      return {
        ...base,
        userId: s.client_reference_id ?? s.metadata?.user_id ?? null,
        email: s.customer_details?.email ?? s.customer_email ?? null,
        customerId: idOf(s.customer),
        subscriptionId: idOf(s.subscription),
        status: s.status === "complete" ? "checkout_complete" : null,
      };
    }
    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted": {
      const sub = event.data.object;
      const status = event.type === "customer.subscription.deleted" ? "canceled" : sub.status;
      const periodEnd = sub.items?.data?.[0]?.current_period_end ?? null;
      return {
        ...base,
        userId: sub.metadata?.user_id ?? null,
        customerId: idOf(sub.customer),
        subscriptionId: sub.id,
        plan: planFromStatus(status),
        status,
        currentPeriodEnd: iso(periodEnd),
        trialEnd: iso(sub.trial_end),
        limits: limitsOf(sub),
      };
    }
    case "invoice.paid":
    case "invoice.payment_failed": {
      const inv = event.data.object;
      const subRef = inv.parent?.subscription_details?.subscription ?? null;
      return {
        ...base,
        email: inv.customer_email ?? null,
        customerId: idOf(inv.customer),
        subscriptionId: idOf(subRef),
        plan: event.type === "invoice.paid" ? "pro" : null,
        status: event.type === "invoice.paid" ? "active" : "past_due",
      };
    }
    default:
      return null;
  }
}
