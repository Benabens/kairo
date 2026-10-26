/**
 * Callback du magic link. Deux formes de lien supportées :
 * - `?token_hash=…&type=email` (template Supabase recommandé, indépendant du
 *   navigateur d'ouverture) → verifyOtp ;
 * - `?code=…` (template par défaut via /verify, flux PKCE) → exchange.
 * Après vérification, tant que les inscriptions sont fermées (KAIRO_SIGNUP_OPEN
 * faux), l'adresse de la session doit être celle du propriétaire.
 */
import { NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { mayEnter, ownerEmail, signupOpen } from "@/lib/access";
import { ATTRIBUTION_COOKIE } from "@/lib/attribution";
import { attributionFor, recordAttribution } from "@/lib/attribution-server";
import { CONSENT_RETURN_COOKIE, afterLoginPath } from "@/lib/oauth-consent";
import { createServerSupabase } from "@/lib/supabase-server";

export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const tokenHash = searchParams.get("token_hash");
  const type = (searchParams.get("type") ?? "email") as EmailOtpType;
  const code = searchParams.get("code");

  const failure = NextResponse.redirect(`${origin}/login?error=invalid`);
  const supabase = await createServerSupabase();

  if (tokenHash) {
    const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
    if (error) return failure;
  } else if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) return failure;
  } else {
    return failure;
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!signupOpen() && ownerEmail() && !mayEnter(user?.email)) {
    await supabase.auth.signOut();
    return NextResponse.redirect(`${origin}/login?error=forbidden`);
  }

  // Source de l'inscription (migration 191), portée par les métadonnées du compte créé.
  await recordAttribution(supabase, attributionFor(user, request.cookies.get(ATTRIBUTION_COOKIE)?.value));
  // Connexion demandée par le consentement OAuth du serveur MCP : on y retourne (lib/oauth-consent.ts).
  const response = NextResponse.redirect(`${origin}${afterLoginPath(request.cookies.get(CONSENT_RETURN_COOKIE)?.value)}`);
  response.cookies.delete(CONSENT_RETURN_COOKIE);
  response.cookies.delete(ATTRIBUTION_COOKIE);
  return response;
}
