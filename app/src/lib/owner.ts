/**
 * « Suis-je le propriétaire ? » — demandé à la BASE, jamais déduit d'une adresse.
 *
 * `public.kairo_is_owner()` (migration 030) compare l'identifiant du compte de la session
 * à celui de Ben : c'est la seule façon de reconnaître le propriétaire (docs/TENANCY.md § 6).
 * Toute fonction réservée à Ben — lancer un scan, la Capture tant qu'elle n'a pas de quota,
 * le journal des scans — se garde avec `isOwner()` CÔTÉ SERVEUR ; masquer un bouton ne
 * protège rien.
 */
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

/** Faux au moindre doute (erreur, RPC absente, session sans compte) : refus par défaut. */
export async function isOwner(sb: SupabaseClient): Promise<boolean> {
  try {
    const { data, error } = await sb.rpc("kairo_is_owner");
    return !error && data === true;
  } catch {
    return false;
  }
}
