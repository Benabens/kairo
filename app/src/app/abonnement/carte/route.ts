/**
 * GET /abonnement/carte — lien de l'e-mail « Ton paiement n'est pas passé » : ouvre le portail
 * Stripe directement sur la mise à jour de la carte. Connecté seulement (sinon : connexion, puis
 * retour ici). Ce GET ne change rien : il crée une session de portail pour le compte connecté ;
 * un antivirus qui ouvre le lien sans session arrive sur la page de connexion.
 */
import { NextResponse } from "next/server";
import { billingEnabled, createPortalSession } from "@/lib/billing-server";
import { billingIdentity, subscriptionOf } from "@/lib/billing-session";
import { PAYWALL_PATH } from "@/lib/paywall";
import { createServerSupabase } from "@/lib/supabase-server";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const origin = new URL(request.url).origin;
  const sb = await createServerSupabase();
  const me = await billingIdentity(sb);
  if (!me) return NextResponse.redirect(`${origin}/login?next=${encodeURIComponent("/abonnement/carte")}`);
  const sub = await subscriptionOf(sb, me.userId).catch(() => null);
  if (!billingEnabled() || !sub?.stripeCustomerId) return NextResponse.redirect(`${origin}${PAYWALL_PATH}`);
  try {
    return NextResponse.redirect(await createPortalSession(sub.stripeCustomerId, origin, { card: true }));
  } catch {
    return NextResponse.redirect(`${origin}/reglages#abonnement`);
  }
}
