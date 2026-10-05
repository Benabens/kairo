/**
 * POST /api/billing/checkout { interval: "monthly" | "yearly" } → { url }
 * Checkout Session Stripe (abonnement Pro, essai 7 j, client réutilisé).
 * Refusé pour le propriétaire (abonnement Claude, jamais facturé) et sans clé Stripe.
 */
import { NextResponse } from "next/server";
import { billingEnabled, createCheckoutSession } from "@/lib/billing-server";
import { billingIdentity, subscriptionOf } from "@/lib/billing-session";
import { rateLimit, tooManyRequests } from "@/lib/rate-limit";
import { createServerSupabase } from "@/lib/supabase-server";

export async function POST(request: Request): Promise<Response> {
  if (!billingEnabled()) {
    return NextResponse.json({ error: "Paiement bientôt disponible (Stripe non configuré)." }, { status: 503 });
  }
  const sb = await createServerSupabase();
  const me = await billingIdentity(sb);
  if (!me) return NextResponse.json({ error: "Non authentifié." }, { status: 401 });
  if (me.owner) return NextResponse.json({ error: "Le propriétaire n'a pas d'abonnement Kairo." }, { status: 400 });
  const limit = await rateLimit(sb, "billing_checkout");
  if (!limit.allowed) return tooManyRequests(limit.retryAfter);
  const body = (await request.json().catch(() => ({}))) as { interval?: string };
  const interval = body.interval === "yearly" ? "yearly" : "monthly";
  const sub = await subscriptionOf(sb, me.userId);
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
