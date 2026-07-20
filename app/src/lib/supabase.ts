/**
 * Client Supabase du navigateur (clé anon + session cookies via @supabase/ssr).
 *
 * Depuis la migration 003, la RLS n'autorise plus que le rôle `authenticated` :
 * les écritures du store (like, kanban, notes…) passent par la session magic
 * link portée par les cookies. `supabaseConfigured` pilote le fallback
 * automatique de `data.ts` : sans variables d'env, l'app tourne intégralement
 * sur les fixtures de `mock-data.ts` — aucune config requise.
 */
import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

/** Vrai si les variables d'env Supabase sont présentes (serveur ET client). */
export const supabaseConfigured = Boolean(url && anonKey);

let client: SupabaseClient | null = null;

/** Instance partagée du client navigateur. */
export function getSupabase(): SupabaseClient {
  if (!url || !anonKey) {
    throw new Error(
      "Supabase non configuré (NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY).",
    );
  }
  client ??= createBrowserClient(url, anonKey);
  return client;
}
