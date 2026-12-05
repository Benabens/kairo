/**
 * « Connecter Gmail » (177) : commence l'autorisation Google pour le compte connecté, en lecture
 * seule. Vérifie AVANT de partir chez Google : session, abonnement (paywall), place libre (100
 * boîtes tant que Google n'a pas vérifié l'application), débit (10 par heure). Retient l'état et
 * le vérificateur PKCE dans un cookie httpOnly scellé, dix minutes. docs/MAIL-CONNECT.md.
 */
import { NextResponse, type NextRequest } from "next/server";
import { GMAIL_BACK_COOKIE, GMAIL_STATE_COOKIE, GMAIL_STATE_TTL_S, authUrl, gmailReturnPath, parseSlots, type ConnectResult } from "@/lib/mail-gmail";
import { gmailConfig, newAttempt } from "@/lib/mail-gmail-server";
import { rateLimit } from "@/lib/rate-limit";
import { supabaseConfigured } from "@/lib/supabase-env";
import { switchOn } from "@/lib/switches";
import { createServerSupabase } from "@/lib/supabase-server";

export const dynamic = "force-dynamic";

function back(request: NextRequest, result: ConnectResult) {
  return NextResponse.redirect(new URL(gmailReturnPath(request.nextUrl.searchParams.get("from"), result), request.url), 303);
}

export async function GET(request: NextRequest) {
  const cfg = gmailConfig();
  if (!cfg || !supabaseConfigured) return back(request, "unavailable");
  // Interrupteur « gmail_sync » (236, docs/SWITCHES.md) : pas de nouvelle connexion pendant la pause.
  if (!(await switchOn("gmail_sync"))) return back(request, "paused");
  const sb = await createServerSupabase();
  const { data } = await sb.auth.getUser();
  const user = data.user;
  if (!user) return NextResponse.redirect(new URL("/login", request.url), 303);
  const access = await sb.rpc("kairo_has_access");
  if (access.error || access.data !== true) return back(request, "paywall");
  const slots = await sb.rpc("mail_gmail_slots");
  if (slots.error) return back(request, "unavailable");
  const places = parseSlots(slots.data);
  if (places && !places.mine && places.used >= places.cap) return back(request, "full");
  const limit = await rateLimit(sb, "gmail_connect");
  if (!limit.allowed) return back(request, "busy");

  const attempt = newAttempt(user.id, cfg.key);
  const res = NextResponse.redirect(authUrl({ clientId: cfg.clientId, redirectUri: cfg.redirectUri, state: attempt.state, challenge: attempt.challenge }), 303);
  res.cookies.set(GMAIL_STATE_COOKIE, attempt.cookie, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/api/mail/google",
    maxAge: GMAIL_STATE_TTL_S,
  });
  if (request.nextUrl.searchParams.get("from") === "bienvenue") {
    res.cookies.set(GMAIL_BACK_COOKIE, "bienvenue", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/api/mail/google",
      maxAge: GMAIL_STATE_TTL_S,
    });
  } else {
    // Une tentative abandonnée depuis l'accueil ne doit pas renvoyer un compte accueilli vers /bienvenue.
    res.cookies.set(GMAIL_BACK_COOKIE, "", { path: "/api/mail/google", maxAge: 0 });
  }
  return res;
}
