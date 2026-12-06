/**
 * Client Supabase côté serveur (RSC, server actions, route handlers) — lié aux
 * cookies de LA requête : la session magic link porte le rôle `authenticated`,
 * seul autorisé par la RLS depuis la migration 003.
 *
 * Vue lecture seule (migration 241, docs/adr/0006) : quand le cookie de la vue est là ET que le
 * jeton est celui du propriétaire (demandé à la base, jamais déduit), chaque requête porte
 * l'en-tête `x-kairo-view-as` — la base lit alors comme le compte visé, en lecture seule — et les
 * claims vus par le serveur sont ceux de ce compte (les pages lisent leur compte dans le jeton).
 * `{ viewAs: false }` : le client du propriétaire tel quel (la page /admin, la sortie de la vue).
 */
import "server-only";
import { cookies } from "next/headers";
import { cache } from "react";
import { createServerClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isOwner } from "./owner";
import { requestedViewAs } from "./view-as";
import { VIEW_AS_HEADER, viewedClaims, type ViewAs } from "./view-as-core";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

async function cookieClient(headers?: Record<string, string>): Promise<SupabaseClient> {
  if (!url || !anonKey) {
    throw new Error(
      "Supabase non configuré (NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY).",
    );
  }
  const store = await cookies();
  return createServerClient(url, anonKey, {
    ...(headers ? { global: { headers } } : {}),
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

/** Le jeton de la requête est-il celui du propriétaire ? Une question à la base par rendu, posée
 *  seulement quand le cookie de la vue est là. */
const tokenIsOwner = cache(async (): Promise<boolean> => isOwner(await cookieClient()));

export async function createServerSupabase(options: { viewAs?: boolean } = {}): Promise<SupabaseClient> {
  const plain = await cookieClient();
  if (options.viewAs === false) return plain;
  const view = await requestedViewAs();
  if (!view || !(await tokenIsOwner())) return plain;
  return viewingClient(view);
}

/** La vue lecture seule en cours, vérifiée (cookie ET jeton du propriétaire), ou `null`. */
export async function activeViewAs(): Promise<ViewAs | null> {
  const view = await requestedViewAs();
  return view && (await tokenIsOwner()) ? view : null;
}

async function viewingClient(view: ViewAs): Promise<SupabaseClient> {
  const sb = await cookieClient({ [VIEW_AS_HEADER]: view.userId });
  const getClaims = sb.auth.getClaims.bind(sb.auth);
  sb.auth.getClaims = (async (...args: Parameters<typeof getClaims>) => {
    const res = await getClaims(...args);
    const claims = res.data?.claims;
    if (!claims) return res;
    return { ...res, data: { ...res.data, claims: viewedClaims(claims, view) } };
  }) as typeof sb.auth.getClaims;
  return sb;
}
