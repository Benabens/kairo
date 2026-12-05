/**
 * Client Supabase du navigateur (clé anon + session cookies via @supabase/ssr).
 *
 * Depuis la migration 003, la RLS n'autorise plus que le rôle `authenticated` :
 * les écritures du store (like, kanban, notes…) passent par la session magic
 * link portée par les cookies. `supabaseConfigured` (`supabase-env.ts`, à part
 * pour ne pas tirer ce client dans chaque page) pilote le fallback automatique
 * de `data.ts` : sans variables d'env, l'app tourne sur les fixtures de
 * `mock-data.ts` — aucune config requise.
 */
import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { READ_ONLY_MESSAGE, VIEW_AS_HEADER } from "./view-as-core";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

let client: SupabaseClient | null = null;

/** Instance partagée du client navigateur. */
export function getSupabase(): SupabaseClient {
  if (!url || !anonKey) {
    throw new Error(
      "Supabase non configuré (NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY).",
    );
  }
  client ??= createBrowserClient(url, anonKey, { global: { fetch: readOnlyAwareFetch } });
  return client;
}

/**
 * Pendant une vue lecture seule (migration 240), le navigateur porte le jeton du propriétaire. Le
 * bandeau de la vue pose `data-kairo-read-only` et `data-kairo-view-as` sur la page : les lectures de
 * PostgREST portent alors l'en-tête de la vue (la base lit comme le compte visé, en lecture seule,
 * après avoir vérifié le jeton du propriétaire) ; toute écriture est refusée ici, sauf le
 * renouvellement de la session (`/auth/v1/`). Storage n'est pas couvert par la base (ADR 0006) :
 * ses écritures tombent sous le même refus.
 */
export const readOnlyAwareFetch: typeof fetch = (input, init) => {
  const page = typeof document !== "undefined" ? document.documentElement.dataset : null;
  if (!page || page.kairoReadOnly !== "1") return fetch(input, init);
  const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
  const href = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  const viewed = page.kairoViewAs;
  const read = method === "GET" || method === "HEAD";
  // Une fonction de la base s'appelle en POST : elle passe avec l'en-tête, la base la tient en
  // lecture seule (une écriture y échoue).
  const rpc = Boolean(viewed) && href.includes("/rest/v1/rpc/");
  if (!read && !rpc && !href.includes("/auth/v1/")) return Promise.reject(new Error(READ_ONLY_MESSAGE));
  if (!viewed || !href.includes("/rest/v1/")) return fetch(input, init);
  const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
  headers.set(VIEW_AS_HEADER, viewed);
  return fetch(input, { ...init, headers });
};
