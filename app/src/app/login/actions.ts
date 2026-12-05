"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { mayEnter, ownerEmail, signupOpen } from "@/lib/access";
import { switchOn } from "@/lib/switches";
import {
  ATTRIBUTION_COOKIE,
  ATTRIBUTION_COOKIE_MAX_AGE,
  ATTRIBUTION_META_KEY,
  attributionFromForm,
  toCookie,
} from "@/lib/attribution";
import { afterSignIn, codeErrorMessage, readCode } from "@/lib/auth-link";
import { googleProviderEnabled } from "@/lib/auth-providers";
import { admitEmailSession } from "@/lib/auth-session";
import { logEvent } from "@/lib/log";
import { CONSENT_RETURN_COOKIE } from "@/lib/oauth-consent";
import { turnstileSiteKey } from "@/lib/captcha";
import { CAPTCHA_PENDING, LOGIN_URL_ERRORS, magicLinkErrorMessage, SIGNUP_CLOSED } from "@/lib/login-errors";
import { siteUrl } from "@/lib/site-url";
import { supabaseConfigured } from "@/lib/supabase-env";
import { createServerSupabase } from "@/lib/supabase-server";

export interface LoginState {
  ok?: string;
  error?: string;
  /** Adresse à laquelle le lien et le code viennent de partir. */
  email?: string;
  /**
   * Code accepté : où aller, en VRAIE navigation (`window.location`). Un `redirect()` d'action
   * rendrait la page dans la même requête, sans le middleware — donc sans le paywall.
   */
  redirect?: string;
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

  if (!signupOpen()) {
    if (!ownerEmail()) return { error: NO_ALLOWLIST };
    if (!mayEnter(email)) return { error: SIGNUP_CLOSED };
  }
  // Interrupteur « signups » (236, = kairo_config.signup_open) : coupé, un compte existant
  // reçoit toujours son lien, une adresse nouvelle se voit répondre « inscriptions fermées ».
  const open = signupOpen() && (await switchOn("signups"));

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

  return {
    ok: "C'est envoyé. Ouvre l'e-mail et clique sur le lien, ou entre ici le code qu'il contient. Les deux expirent dans une heure.",
    email,
  };
}

/**
 * Repli par CODE (lib/auth-link.ts) : le code à 6 chiffres du même e-mail que le lien, pour une
 * messagerie qui casse le lien ou un e-mail lu sur un autre appareil. Mêmes verrous qu'un lien :
 * inscriptions fermées vérifiées avant Supabase puis après (lib/auth-session.ts), source de
 * l'inscription, retour vers le consentement OAuth en attente, paywall au middleware (d'où la
 * navigation complète, `LoginState.redirect`). Supabase plafonne les vérifications (« Token
 * verifications », par adresse IP — ici celles de Vercel).
 */
export async function verifyEmailCode(_prev: LoginState, formData: FormData): Promise<LoginState> {
  if (!supabaseConfigured) return { error: NOT_CONFIGURED };

  const email = String(formData.get("email") ?? "")
    .trim()
    .toLowerCase();
  if (!email) return { error: "Entre l'adresse à laquelle le code a été envoyé." };
  const token = readCode(formData.get("code"));
  if (!token) return { error: "Entre le code à 6 chiffres reçu par e-mail." };
  if (!signupOpen()) {
    if (!ownerEmail()) return { error: NO_ALLOWLIST };
    if (!mayEnter(email)) return { error: SIGNUP_CLOSED };
  }

  const supabase = await createServerSupabase();
  const { data, error } = await supabase.auth.verifyOtp({ email, token, type: "email" });
  if (error) {
    logEvent("warn", "login.code_refused", { status: error.status, code: error.code });
    return { error: codeErrorMessage(error) };
  }

  const store = await cookies();
  if (!(await admitEmailSession(supabase, data.user, store.get(ATTRIBUTION_COOKIE)?.value))) {
    return { error: LOGIN_URL_ERRORS.forbidden };
  }
  const next = afterSignIn(store.get(CONSENT_RETURN_COOKIE)?.value, String(formData.get("next") ?? ""));
  store.delete(CONSENT_RETURN_COOKIE);
  store.delete(ATTRIBUTION_COOKIE);
  return { redirect: next };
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
