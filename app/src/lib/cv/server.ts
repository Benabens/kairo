/**
 * « Mon CV » côté serveur — la session du compte et les erreurs rendues à l'écran, communes aux
 * actions de Mon CV (`actions.ts`) et de l'adaptation à une offre (`adapt-actions.ts`).
 *
 * Sans compte ici (démonstration, accès local sans connexion) : null, et l'action le dit.
 * Rien de ce que contient le CV n'entre dans un journal : seul le type d'une erreur y va.
 */
import "server-only";
import { headers } from "next/headers";
import type { SupabaseClient } from "@supabase/supabase-js";
import { devAuthEnabled } from "../dev-auth";
import { logEvent } from "../log";
import { supabaseConfigured } from "../supabase-env";
import { createServerSupabase } from "../supabase-server";

export type Done = { ok: true } | { ok: false; error: string };
export interface CvAccount {
  sb: SupabaseClient;
  userId: string;
}

export async function cvAccount(): Promise<CvAccount | null> {
  if (!supabaseConfigured || devAuthEnabled((await headers()).get("host"))) return null;
  const sb = await createServerSupabase();
  const { data } = await sb.auth.getClaims();
  const userId = (data?.claims as { sub?: string } | undefined)?.sub;
  return userId ? { sb, userId } : null;
}

/** Une erreur pour l'écran : la phrase si elle est faite pour lui (majuscule, courte), sinon `fallback`. */
export function cvFailed(err: unknown, fallback: string, event: string): { ok: false; error: string } {
  // Le message d'une erreur de la base peut citer une valeur : seul son type va au journal.
  logEvent("warn", event, { error: err instanceof Error ? err.name : typeof err });
  return { ok: false, error: err instanceof Error && /^[A-ZÀ-Ü1-9]/.test(err.message) && err.message.length < 160 ? err.message : fallback };
}
