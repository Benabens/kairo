/**
 * Callback du magic link. Deux formes de lien supportées :
 * - `?token_hash=…&type=email` (template Supabase recommandé, indépendant du
 *   navigateur d'ouverture) → verifyOtp ;
 * - `?code=…` (template par défaut via /verify, flux PKCE) → exchange.
 * Après vérification, l'adresse de la session doit être ALLOWED_EMAIL.
 */
import { NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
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

  const allowed = (process.env.ALLOWED_EMAIL ?? "").trim().toLowerCase();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (allowed && (user?.email ?? "").toLowerCase() !== allowed) {
    await supabase.auth.signOut();
    return NextResponse.redirect(`${origin}/login?error=forbidden`);
  }

  return NextResponse.redirect(`${origin}/`);
}
