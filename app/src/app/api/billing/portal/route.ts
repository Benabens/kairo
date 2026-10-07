/** POST /api/billing/portal → { url } : Customer Portal Stripe (gérer / résilier). */
import { NextResponse } from "next/server";
import { billingEnabled, createPortalSession } from "@/lib/billing-server";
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
  const limit = await rateLimit(sb, "billing_portal");
  if (!limit.allowed) return tooManyRequests(limit.retryAfter);
  const sub = await subscriptionOf(sb, me.userId);
  if (!sub.stripeCustomerId) return NextResponse.json({ error: "Aucun client Stripe pour ce compte." }, { status: 404 });
  try {
    return NextResponse.json({ url: await createPortalSession(sub.stripeCustomerId, new URL(request.url).origin) });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Stripe indisponible." }, { status: 502 });
  }
}
