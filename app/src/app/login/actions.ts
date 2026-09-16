"use server";

import { headers } from "next/headers";
import { siteUrl } from "@/lib/site-url";
import { supabaseConfigured } from "@/lib/supabase";
import { createServerSupabase } from "@/lib/supabase-server";

export interface LoginState {
  ok?: string;
  error?: string;
}

/**
 * Envoi du magic link. Le verrou est SERVEUR : toute adresse différente de
 * ALLOWED_EMAIL est refusée avant même d'appeler Supabase (et le trigger DB
 * de la migration 003 bloque de toute façon la création d'un autre compte).
 */
export async function sendMagicLink(
  _prev: LoginState,
  formData: FormData,
): Promise<LoginState> {
  if (!supabaseConfigured) {
    return {
      error:
        "Supabase n'est pas configuré : l'app tourne sur les données de démonstration, sans connexion.",
    };
  }

  const email = String(formData.get("email") ?? "")
    .trim()
    .toLowerCase();
  if (!email) return { error: "Entre ton adresse email." };

  const allowed = (process.env.ALLOWED_EMAIL ?? "").trim().toLowerCase();
  if (!allowed) {
    return { error: "ALLOWED_EMAIL manquant côté serveur — connexion refusée par défaut." };
  }
  if (email !== allowed) {
    return { error: "Cette adresse n'est pas autorisée sur ce Kairo." };
  }

  // Origine de la requête (le navigateur l'envoie sur un POST) ; sinon l'URL
  // publique du site. Le lien doit figurer dans les « Redirect URLs » de
  // Supabase Auth (cf. DEPLOY.md), faute de quoi Supabase retombe sur son Site URL.
  const h = await headers();
  const origin = h.get("origin") ?? siteUrl();

  const supabase = await createServerSupabase();
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: {
      shouldCreateUser: false,
      emailRedirectTo: `${origin}/auth/confirm`,
    },
  });
  if (error) return { error: `Envoi impossible : ${error.message}` };

  return { ok: "Lien envoyé — ouvre ta boîte mail (le lien expire vite)." };
}
