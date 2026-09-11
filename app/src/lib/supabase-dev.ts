/**
 * Client Supabase service-role — DÉVELOPPEMENT LOCAL UNIQUEMENT.
 *
 * En mode bypass (`DEV_SKIP_AUTH`, voir `dev-auth.ts`), aucune session magic
 * link n'existe : la RLS (`authenticated` seulement depuis la migration 003)
 * renverrait 0 ligne et l'app retomberait sur les fixtures. Ce client lit la
 * base avec la clé service-role, qui bypasse la RLS, pour afficher les VRAIES
 * données en local.
 *
 * GARDE-FOU STRICT : en production (`NODE_ENV === "production"`, posé par
 * Vercel/`next build`), cette fabrique renvoie TOUJOURS `null` — la clé
 * service-role ne sert jamais à rendre des pages en prod, quoi que vaille
 * `DEV_SKIP_AUTH`. Elle est aussi conditionnée à `DEV_SKIP_AUTH === "true"`
 * (défense en profondeur : un appelant qui oublierait `devAuthEnabled()` ne
 * l'obtient pas). La clé reste server-only : variable non `NEXT_PUBLIC_`,
 * module marqué `server-only` — rien ne peut fuiter dans un bundle client.
 */
import "server-only";
import { createClient } from "@supabase/supabase-js";
import type { SupabaseClient } from "@supabase/supabase-js";

let client: SupabaseClient | null = null;

/**
 * Client service-role pour les lectures serveur du mode bypass dev, ou `null`
 * si le contexte l'interdit (prod, bypass inactif) ou si la config manque
 * (URL ou clé absente → l'appelant garde son fallback mocks).
 */
export function createDevServiceSupabase(): SupabaseClient | null {
  if (process.env.NODE_ENV === "production") return null; // garde-fou prod — non négociable
  if (process.env.DEV_SKIP_AUTH !== "true") return null;

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return null;

  // Pas de cookies ni de session à gérer : un singleton nu suffit.
  client ??= createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return client;
}
