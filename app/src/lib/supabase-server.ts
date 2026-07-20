/**
 * Client Supabase côté serveur (RSC, server actions, route handlers) — lié aux
 * cookies de LA requête : la session magic link porte le rôle `authenticated`,
 * seul autorisé par la RLS depuis la migration 003.
 */
import "server-only";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

export async function createServerSupabase(): Promise<SupabaseClient> {
  if (!url || !anonKey) {
    throw new Error(
      "Supabase non configuré (NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY).",
    );
  }
  const store = await cookies();
  return createServerClient(url, anonKey, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (cookiesToSet) => {
        try {
          cookiesToSet.forEach(({ name, value, options }) =>
            store.set(name, value, options),
          );
        } catch {
          // Rendu d'un Server Component : écriture de cookies interdite.
          // Le middleware rafraîchit la session — on peut ignorer.
        }
      },
    },
  });
}
