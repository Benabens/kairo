/**
 * Enregistre la source d'une inscription (migration 191) au retour de la connexion.
 * Ne casse JAMAIS une connexion : RPC absente, erreur réseau, rien à écrire → on passe.
 * La base décide (compte de moins de 24 h, une seule fois) ; ici, on ne fait que lui
 * transmettre des valeurs déjà nettoyées.
 */
import "server-only";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { ATTRIBUTION_META_KEY, cleanAttribution, fromCookie, rpcArgs, type Attribution } from "./attribution";

/** La source portée par le compte (flux e-mail), sinon par le cookie (flux Google). */
export function attributionFor(user: User | null | undefined, cookieValue: string | undefined): Attribution | null {
  const meta = (user?.user_metadata ?? {}) as Record<string, unknown>;
  return cleanAttribution(meta[ATTRIBUTION_META_KEY]) ?? fromCookie(cookieValue);
}

export async function recordAttribution(sb: SupabaseClient, a: Attribution | null): Promise<void> {
  if (!a) return;
  try {
    // Une base lente ne retarde pas l'arrivée dans l'app de plus d'une seconde et demie.
    await sb.rpc("record_signup_attribution", rpcArgs(a)).abortSignal(AbortSignal.timeout(1500));
  } catch {
    // Mesure seulement : jamais au prix d'une connexion.
  }
}
