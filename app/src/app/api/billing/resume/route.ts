/** POST /api/billing/resume → { ok } : annule la résiliation programmée (Réglages › « Reprendre l'abonnement »). */
import { NextResponse } from "next/server";
import { sameOriginPost } from "@/lib/auth-link";
import { billingEnabled, resumeSubscription } from "@/lib/billing-server";
import { billingIdentity, subscriptionOf } from "@/lib/billing-session";
import { CONTACT_EMAIL } from "@/lib/legal";
import { rateLimit, tooManyRequests } from "@/lib/rate-limit";
import { createServerSupabase } from "@/lib/supabase-server";

export async function POST(request: Request): Promise<Response> {
  if (!sameOriginPost(request.headers)) return NextResponse.json({ error: "Requête refusée : elle ne vient pas de Kairo." }, { status: 403 });
  if (!billingEnabled()) return NextResponse.json({ error: "Le paiement est indisponible pour l'instant." }, { status: 503 });
  const sb = await createServerSupabase();
  const me = await billingIdentity(sb);
  if (!me) return NextResponse.json({ error: "Ta session a expiré : reconnecte-toi, puis recommence." }, { status: 401 });
  const limit = await rateLimit(sb, "billing_portal");
  if (!limit.allowed) return tooManyRequests(limit.retryAfter);
  const sub = await subscriptionOf(sb, me.userId);
  if (!sub.stripeSubscriptionId) return NextResponse.json({ error: "Aucun abonnement à reprendre." }, { status: 404 });
  try {
    await resumeSubscription(sub.stripeSubscriptionId);
  } catch {
    return NextResponse.json(
      { error: `L'abonnement n'a pas pu être repris. Réessaie dans un moment, ou écris à ${CONTACT_EMAIL}.` },
      { status: 502 },
    );
  }
  return NextResponse.json({ ok: true });
}
