"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { mayEnter, ownerEmail, signupOpen } from "@/lib/access";
import {
  ATTRIBUTION_COOKIE,
  ATTRIBUTION_COOKIE_MAX_AGE,
  ATTRIBUTION_META_KEY,
  attributionFromForm,
  toCookie,
} from "@/lib/attribution";
import { googleProviderEnabled } from "@/lib/auth-providers";
import { logEvent } from "@/lib/log";
import { turnstileSiteKey } from "@/lib/captcha";
import { CAPTCHA_PENDING, magicLinkErrorMessage, SIGNUP_CLOSED } from "@/lib/login-errors";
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
 * Envoi du magic link. Le verrou est SERVEUR. Inscriptions fermées (défaut) : toute
 * adresse différente de celle du propriétaire est refusée avant même d'appeler Supabase
 * (et le trigger DB bloque de toute façon la création d'un autre compte). Ouvertes :
 * le même lien connecte un compte existant ou en crée un — la réponse est la même dans
 * les deux cas, elle ne dit pas si l'adresse a déjà un compte.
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

  const open = signupOpen();
  if (!open) {
    if (!ownerEmail()) return { error: NO_ALLOWLIST };
    if (!mayEnter(email)) return { error: SIGNUP_CLOSED };
  }

  // Défi anti-robot (lib/captcha.ts) : s'il est en place, pas de jeton = pas d'envoi.
  const captchaToken = String(formData.get("captchaToken") ?? "").trim();
  if (turnstileSiteKey() && !captchaToken) return { error: CAPTCHA_PENDING };

  const origin = await requestOrigin();
  const supabase = await createServerSupabase();
  // Source de la visite (utm, ref) : métadonnées écrites par Supabase à la CRÉATION du
  // compte seulement (un compte existant n'est pas touché). Relue par /auth/confirm.
  const attribution = open ? attributionFromForm(formData) : null;
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: {
      shouldCreateUser: open,
      emailRedirectTo: `${origin}/auth/confirm`,
      ...(attribution ? { data: { [ATTRIBUTION_META_KEY]: attribution } } : {}),
      ...(captchaToken ? { captchaToken } : {}),
    },
  });
  if (error) {
    // Ni l'adresse ni le message de Supabase : le statut et le code suffisent au diagnostic.
    logEvent("warn", "login.link_failed", { status: error.status, code: error.code, signupOpen: open });
    return { error: magicLinkErrorMessage(error, open) };
  }

  return { ok: "Lien envoyé. Ouvre ta boîte mail : il expire vite." };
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
export async function signInWithGoogle(_prev?: LoginState, formData?: FormData): Promise<LoginState> {
  if (!supabaseConfigured) return { error: NOT_CONFIGURED };
  if (!signupOpen() && !ownerEmail()) return { error: NO_ALLOWLIST };

  if ((await googleProviderEnabled()) === false) {
    return {
      error:
        "La connexion avec Google n'est pas disponible pour l'instant. Utilise le lien par email.",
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
  // Source de la visite : Google ne transporte pas de métadonnées, d'où un cookie d'une
  // heure, posé à ce clic seulement, relu puis effacé par /auth/callback (page Cookies).
  const attribution = signupOpen() && formData ? attributionFromForm(formData) : null;
  if (attribution) {
    (await cookies()).set(ATTRIBUTION_COOKIE, toCookie(attribution), {
      httpOnly: true,
      secure: origin.startsWith("https://"),
      sameSite: "lax",
      path: "/",
      maxAge: ATTRIBUTION_COOKIE_MAX_AGE,
    });
  }
  redirect(data.url);
}
