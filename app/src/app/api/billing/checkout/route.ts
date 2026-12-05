/**
 * POST /api/billing/checkout → { url }
 * Corps : { interval: "monthly" | "yearly" } (défaut : mensuel).
 * Checkout Session Stripe (abonnement Pro, payant dès la souscription, client réutilisé).
 * Refusé pour le propriétaire (abonnement Claude, jamais facturé), sans clé Stripe, et pour
 * un compte qui a déjà un abonnement en cours (409 : il se gère dans le portail).
 */
import { NextResponse } from "next/server";
import { billingEnabled, checkoutClosedReason, createCheckoutSession } from "@/lib/billing-server";
import { billingIdentity, subscriptionOf } from "@/lib/billing-session";
import { LIVE_SUBSCRIPTION_STATUSES } from "@/lib/paywall";
import { isBillingInterval } from "@/lib/plans";
import { rateLimit, tooManyRequests } from "@/lib/rate-limit";
import { createServerSupabase } from "@/lib/supabase-server";
import { errorSummary, logEvent } from "@/lib/log";

export async function POST(request: Request): Promise<Response> {
  if (!billingEnabled()) {
    return NextResponse.json({ error: "Paiement bientôt disponible (Stripe non configuré)." }, { status: 503 });
  }
  const sb = await createServerSupabase();
  const me = await billingIdentity(sb);
  if (!me) return NextResponse.json({ error: "Non authentifié." }, { status: 401 });
  if (me.owner) return NextResponse.json({ error: "Le propriétaire n'a pas d'abonnement Kairo." }, { status: 400 });
  // Clé de test alors que les inscriptions sont ouvertes : le bouton est déjà « bientôt », la
  // route refuse aussi (sinon la carte 4242 donnerait le Pro à tous).
  const closed = checkoutClosedReason();
  if (closed) {
    logEvent("warn", "billing_checkout_closed", { userId: me.userId, reason: closed });
    return NextResponse.json({ error: "Le plan Pro n'est pas encore ouvert." }, { status: 503 });
  }
  // Accès suspendu par l'exploitant (240) : pas de nouvel abonnement tant que dure la suspension.
  const suspended = await sb.rpc("kairo_access_blocked").then((r) => r.data === true, () => false);
  if (suspended) return NextResponse.json({ error: "Ton accès est suspendu : écris-nous pour en parler." }, { status: 403 });
  const limit = await rateLimit(sb, "billing_checkout");
  if (!limit.allowed) return tooManyRequests(limit.retryAfter);
  // Périodicité demandée par l'écran ; tout autre contenu vaut « mensuel ».
  const body = (await request.json().catch(() => null)) as { interval?: unknown } | null;
  const interval = isBillingInterval(body?.interval) ? body.interval : "monthly";
  let sub;
  try {
    sub = await subscriptionOf(sb, me.userId, { strict: true });
  } catch (err) {
    logEvent("error", "billing_checkout_unreadable", { userId: me.userId, error: errorSummary(err) });
    return NextResponse.json({ error: "Ton abonnement est illisible pour l'instant. Réessaie dans un moment." }, { status: 503 });
  }
  // Un abonnement en cours (même en retard de paiement) se gère dans le portail : pas de second.
  if (LIVE_SUBSCRIPTION_STATUSES.includes(sub.status)) {
    return NextResponse.json({ error: "Tu as déjà un abonnement Kairo Pro. Gère-le depuis « Gérer l'abonnement »." }, { status: 409 });
  }
  try {
    const url = await createCheckoutSession({
      userId: me.userId,
      email: me.email,
      customerId: sub.stripeCustomerId,
      interval,
      origin: new URL(request.url).origin,
    });
    return NextResponse.json({ url });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Stripe indisponible." }, { status: 502 });
  }
}
