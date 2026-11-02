/**
 * Ce qui suit un lien ou un code d'e-mail vérifié (`/auth/verify`, « Entrer le code reçu ») : verrou
 * d'inscription, puis source de l'inscription (migration 191). Google a le sien (`/auth/callback`).
 */
import "server-only";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { mayEnter, ownerEmail, signupOpen } from "./access";
import { attributionFor, recordAttribution } from "./attribution-server";

/**
 * Inscriptions fermées (KAIRO_SIGNUP_OPEN faux) : l'adresse de la session doit être celle du
 * propriétaire, sinon la session est fermée tout de suite (`false`). Le paywall, lui, se joue au
 * middleware à la page suivante.
 */
export async function admitEmailSession(
  supabase: SupabaseClient,
  user: User | null | undefined,
  attributionCookie: string | undefined,
): Promise<boolean> {
  if (!signupOpen() && ownerEmail() && !mayEnter(user?.email)) {
    await supabase.auth.signOut().catch(() => undefined);
    return false;
  }
  await recordAttribution(supabase, attributionFor(user, attributionCookie));
  return true;
}
