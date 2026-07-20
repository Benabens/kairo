/**
 * Client Supabase de l'app (clé anon, RLS — migration 002).
 *
 * `supabaseConfigured` pilote le fallback automatique de `data.ts` : sans
 * variables d'env, l'app tourne intégralement sur les fixtures de
 * `mock-data.ts` — aucune config requise pour lancer le projet.
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

/** Vrai si les variables d'env Supabase sont présentes (serveur ET client). */
export const supabaseConfigured = Boolean(url && anonKey);

let client: SupabaseClient | null = null;

/** Instance partagée (une par contexte serveur / navigateur). */
export function getSupabase(): SupabaseClient {
  if (!url || !anonKey) {
    throw new Error(
      "Supabase non configuré (NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY).",
    );
  }
  client ??= createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return client;
}
