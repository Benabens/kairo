"use server";

import { cookies, headers } from "next/headers";
import { afterSignIn } from "@/lib/auth-link";
import { admitEmailSession } from "@/lib/auth-session";
import { turnstileSiteKey } from "@/lib/captcha";
import { logEvent } from "@/lib/log";
import { CAPTCHA_PENDING } from "@/lib/login-errors";
import { CONSENT_RETURN_COOKIE } from "@/lib/oauth-consent";
import {
  clientIp,
  isReviewAccount,
  REVIEW_LOGIN_RATE,
  REVIEW_LOGIN_REFUSED,
  REVIEW_LOGIN_UNAVAILABLE,
  REVIEW_PASSWORD_MAX,
  reviewThrottleKeys,
} from "@/lib/review-login";
import { supabaseConfigured } from "@/lib/supabase-env";
import { createServerSupabase } from "@/lib/supabase-server";
import type { LoginState } from "../actions";

/**
 * Connexion par mot de passe d'un compte de RELECTURE (lib/review-login.ts). Dans l'ordre : défi
 * anti-robot, garde-fou de débit en base (par IP et par adresse, migration 226), mot de passe
 * (Supabase Auth, qui vérifie aussi le défi), drapeau de relecture — sans lui, la session tout juste
 * ouverte est refermée. Puis les mêmes verrous qu'un code e-mail : inscriptions fermées
 * (`admitEmailSession`), retour vers le consentement OAuth en attente, navigation complète (paywall
 * au middleware). Tous les refus d'identifiants disent la même phrase.
 */
export async function signInForReview(_prev: LoginState, formData: FormData): Promise<LoginState> {
  if (!supabaseConfigured) return { error: REVIEW_LOGIN_UNAVAILABLE };

  const email = String(formData.get("email") ?? "")
    .trim()
    .toLowerCase();
  const password = String(formData.get("password") ?? "");
  if (!email || !password || password.length > REVIEW_PASSWORD_MAX) return { error: REVIEW_LOGIN_REFUSED };

  const captchaToken = String(formData.get("captchaToken") ?? "").trim();
  if (turnstileSiteKey() && !captchaToken) return { error: CAPTCHA_PENDING };

  const supabase = await createServerSupabase();
  const { data: admitted, error: throttleError } = await supabase.rpc("review_login_throttle", {
    p_keys: reviewThrottleKeys(clientIp(await headers()), email),
  });
  if (throttleError) {
    // Migration 226 absente ou base injoignable : la page reste fermée.
    logEvent("warn", "login.review_unavailable", { code: throttleError.code });
    return { error: REVIEW_LOGIN_UNAVAILABLE };
  }
  if (admitted !== true) {
    logEvent("warn", "login.review_rate");
    return { error: REVIEW_LOGIN_RATE };
  }

  const { data, error } = await supabase.auth.signInWithPassword({
    email,
    password,
    ...(captchaToken ? { options: { captchaToken } } : {}),
  });
  if (error || !data.user) {
    logEvent("warn", "login.review_refused", { status: error?.status, code: error?.code });
    return { error: error?.code === "captcha_failed" ? CAPTCHA_PENDING : REVIEW_LOGIN_REFUSED };
  }
  if (!isReviewAccount(data.user, new Date())) {
    // Un compte ordinaire qui aurait un mot de passe n'entre pas par ici. `local` : ses autres
    // sessions (son téléphone…) ne sont pas touchées.
    await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
    logEvent("warn", "login.review_not_allowlisted");
    return { error: REVIEW_LOGIN_REFUSED };
  }

  const store = await cookies();
  if (!(await admitEmailSession(supabase, data.user, undefined))) return { error: REVIEW_LOGIN_REFUSED };
  const next = afterSignIn(store.get(CONSENT_RETURN_COOKIE)?.value, String(formData.get("next") ?? ""));
  store.delete(CONSENT_RETURN_COOKIE);
  logEvent("info", "login.review_ok");
  return { redirect: next };
}
