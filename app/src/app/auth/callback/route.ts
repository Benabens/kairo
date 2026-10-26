/**
 * Callback OAuth (« Continuer avec Google »). Supabase renvoie ici après le
 * consentement Google, avec `?code=…` (flux PKCE : le code verifier est dans
 * un cookie posé par l'action serveur `signInWithGoogle`).
 *
 * SÉCURITÉ — tant que les inscriptions sont fermées (KAIRO_SIGNUP_OPEN faux, le
 * défaut ; docs/TENANCY.md § 7), trois verrous, dans l'ordre :
 *   1. trigger DB `kairo_signup_allowlist` (migrations 003/005/034) : un compte
 *      Google inconnu ne peut pas être créé → Supabase renvoie ici une erreur
 *      (« Database error saving new user ») → /login?error=forbidden ;
 *   2. ici : l'adresse de la session doit être celle du propriétaire, sinon
 *      déconnexion immédiate (révocation côté Supabase + purge des cookies) ;
 *   3. middleware : même contrôle à chaque requête (updateSession).
 * Sans ALLOWED_EMAIL côté serveur, on refuse par défaut.
 * Inscriptions ouvertes : tout compte que la base a accepté entre ; un nouveau
 * compte passe par l'accueil (`/bienvenue`) avant le reste de l'app.
 */
import { NextResponse, type NextRequest } from "next/server";
import { mayEnter } from "@/lib/access";
import { ATTRIBUTION_COOKIE } from "@/lib/attribution";
import { attributionFor, recordAttribution } from "@/lib/attribution-server";
import { purgeSupabaseCookies } from "@/lib/auth-guard";
import { CONSENT_RETURN_COOKIE, afterLoginPath } from "@/lib/oauth-consent";
import { createServerSupabase } from "@/lib/supabase-server";

type Reason = "forbidden" | "oauth" | "invalid";

const FORBIDDEN_HINT = /database error saving new user|non autoris|signup.*disabled/i;

export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const providerError = searchParams.get("error") ?? searchParams.get("error_code");
  const description = searchParams.get("error_description") ?? "";

  const fail = (reason: Reason): NextResponse => {
    const response = NextResponse.redirect(`${origin}/login?error=${reason}`);
    // Purge : code verifier PKCE et tout début de session.
    purgeSupabaseCookies(request, response);
    response.cookies.delete(ATTRIBUTION_COOKIE);
    return response;
  };

  // Supabase relaie ici les erreurs du fournisseur ou de la création de
  // compte (query string) : consentement refusé, compte inconnu bloqué par le
  // trigger…
  if (providerError) return fail(FORBIDDEN_HINT.test(description) ? "forbidden" : "oauth");
  if (!code) return fail("invalid");

  const supabase = await createServerSupabase();
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) return fail(FORBIDDEN_HINT.test(error.message) ? "forbidden" : "oauth");

  const email = (data.user?.email ?? data.session?.user?.email ?? "").trim().toLowerCase();
  if (!email || !mayEnter(email)) {
    // Session révoquée côté Supabase (refresh token inutilisable), puis cookies
    // purgés par `fail` : rien ne subsiste ni ici ni là-bas.
    await supabase.auth.signOut({ scope: "global" }).catch(() => undefined);
    return fail("forbidden");
  }

  // Source de l'inscription (migration 191) : la base n'écrit que pour un compte neuf.
  await recordAttribution(supabase, attributionFor(data.user, request.cookies.get(ATTRIBUTION_COOKIE)?.value));
  // Connexion demandée par le consentement OAuth du serveur MCP : on y retourne (lib/oauth-consent.ts).
  const response = NextResponse.redirect(`${origin}${afterLoginPath(request.cookies.get(CONSENT_RETURN_COOKIE)?.value)}`);
  response.cookies.delete(CONSENT_RETURN_COOKIE);
  response.cookies.delete(ATTRIBUTION_COOKIE);
  return response;
}
