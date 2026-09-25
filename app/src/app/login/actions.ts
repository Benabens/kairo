"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { allowedEmail } from "@/lib/auth-guard";
import { googleProviderEnabled } from "@/lib/auth-providers";
import { siteUrl } from "@/lib/site-url";
import { supabaseConfigured } from "@/lib/supabase";
import { createServerSupabase } from "@/lib/supabase-server";

export interface LoginState {
  ok?: string;
  error?: string;
}

const NOT_CONFIGURED =
  "Supabase n'est pas configuré : l'app tourne sur les données de démonstration, sans connexion.";
const NO_ALLOWLIST = "ALLOWED_EMAIL manquant côté serveur — connexion refusée par défaut.";

/**
 * Origine de la requête (le navigateur l'envoie sur un POST) ; sinon l'URL
 * publique du site. Les callbacks (`/auth/confirm`, `/auth/callback`) doivent
 * figurer dans les « Redirect URLs » de Supabase Auth (cf. DEPLOY.md,
 * docs/AUTH-GOOGLE.md), en prod ET en local (localhost:3005).
 */
async function requestOrigin(): Promise<string> {
  const h = await headers();
  return h.get("origin") ?? siteUrl();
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
  if (!supabaseConfigured) return { error: NOT_CONFIGURED };

  const email = String(formData.get("email") ?? "")
    .trim()
    .toLowerCase();
  if (!email) return { error: "Entre ton adresse email." };

  const allowed = allowedEmail();
  if (!allowed) return { error: NO_ALLOWLIST };
  if (email !== allowed) {
    return { error: "Cette adresse n'est pas autorisée sur ce Kairo." };
  }

  const origin = await requestOrigin();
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

/**
 * « Continuer avec Google » — démarré CÔTÉ SERVEUR (flux PKCE : le code
 * verifier est posé en cookie ici, relu par /auth/callback). Le contrôle de
 * l'adresse ne peut pas se faire avant Google : il a lieu dans le callback,
 * puis à chaque requête dans le middleware — et le trigger DB empêche de
 * toute façon la création d'un compte inconnu.
 *
 * Tant que le fournisseur n'est pas activé dans Supabase, on refuse ici avec
 * un message clair au lieu de laisser Supabase répondre un JSON brut.
 */
export async function signInWithGoogle(): Promise<LoginState> {
  if (!supabaseConfigured) return { error: NOT_CONFIGURED };
  if (!allowedEmail()) return { error: NO_ALLOWLIST };

  if ((await googleProviderEnabled()) === false) {
    return {
      error:
        "Google n'est pas encore activé sur ce Kairo (identifiants à coller dans Supabase — docs/AUTH-GOOGLE.md). Utilise le lien par email.",
    };
  }

  const origin = await requestOrigin();
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: `${origin}/auth/callback`,
      skipBrowserRedirect: true,
    },
  });
  if (error || !data?.url) {
    return { error: `Connexion Google impossible : ${error?.message ?? "URL de redirection absente"}.` };
  }
  redirect(data.url);
}
