/**
 * Client Supabase côté serveur pour le contexte de la requête — partagé par les actions :
 * - bypass dev local → session du propriétaire (`supabase-dev.ts`, jamais en prod) ;
 * - sinon → client lié aux cookies (session du compte) ;
 * - sans config Supabase (fixtures) → `null`.
 */
import "server-only";
import { headers } from "next/headers";
import type { SupabaseClient } from "@supabase/supabase-js";
import { devAuthEnabled } from "./dev-auth";
import { supabaseConfigured } from "./supabase-env";
import { createDevOwnerSupabase } from "./supabase-dev";
import { createServerSupabase } from "./supabase-server";

export async function serverSupabase(): Promise<SupabaseClient | null> {
  if (!supabaseConfigured) return null;
  if (devAuthEnabled((await headers()).get("host"))) {
    const dev = await createDevOwnerSupabase();
    if (dev) return dev;
  }
  return createServerSupabase();
}

/** L'identifiant du compte connecté (jeton vérifié), ou `null`. */
export async function accountId(sb: SupabaseClient): Promise<string | null> {
  const { data } = await sb.auth.getClaims();
  const sub = (data?.claims as { sub?: string } | undefined)?.sub;
  return typeof sub === "string" ? sub : null;
}
