"use server";

import { billingIdentity, subscriptionOf } from "@/lib/billing-session";
import { supabaseConfigured } from "@/lib/supabase-env";
import { createServerSupabase } from "@/lib/supabase-server";

/**
 * Au retour du paiement : l'abonnement est-il arrivé ? (le webhook de Stripe met quelques
 * secondes). Lu sous la RLS du compte — sa ligne `subscription` reste lisible sans abonnement.
 */
export async function subscriptionArrived(): Promise<boolean> {
  if (!supabaseConfigured) return false;
  try {
    const sb = await createServerSupabase();
    const me = await billingIdentity(sb);
    if (!me) return false;
    if (me.owner) return true;
    return (await subscriptionOf(sb, me.userId)).subscribed;
  } catch {
    return false;
  }
}
