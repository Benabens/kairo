/**
 * « Connecter Gmail » (177) : retour de Google. L'état doit être celui du cookie scellé de CE
 * compte (sinon refusé) ; le jeton ne doit donner QUE la lecture (sinon révoqué et refusé) ; le
 * jeton de rafraîchissement est scellé puis remis à la base (`mail_gmail_save` : paywall,
 * plafond), qui lance la première lecture et le rattrapage. Un échec après l'échange révoque le
 * jeton chez Google : rien ne reste ouvert. Aucun jeton, aucune adresse dans un journal.
 */
import { NextResponse, type NextRequest } from "next/server";
import { GMAIL_BACK_COOKIE, GMAIL_STATE_COOKIE, gmailReturnPath, scopeIsReadOnly, type ConnectResult } from "@/lib/mail-gmail";
import { exchangeCode, gmailAddress, gmailConfig, readAttempt, revokeToken, sealToken } from "@/lib/mail-gmail-server";
import { logEvent } from "@/lib/log";
import { supabaseConfigured } from "@/lib/supabase-env";
import { createServerSupabase } from "@/lib/supabase-server";

export const dynamic = "force-dynamic";

function back(request: NextRequest, result: ConnectResult) {
  const from = request.cookies.get(GMAIL_BACK_COOKIE)?.value;
  const res = NextResponse.redirect(new URL(gmailReturnPath(from, result), request.url), 303);
  res.cookies.set(GMAIL_STATE_COOKIE, "", { path: "/api/mail/google", maxAge: 0 });
  res.cookies.set(GMAIL_BACK_COOKIE, "", { path: "/api/mail/google", maxAge: 0 });
  return res;
}

export async function GET(request: NextRequest) {
  const cfg = gmailConfig();
  if (!cfg || !supabaseConfigured) return back(request, "unavailable");
  const params = request.nextUrl.searchParams;
  if (params.get("error")) return back(request, "denied");
  const code = params.get("code") ?? "";
  const state = params.get("state") ?? "";
  const sb = await createServerSupabase();
  const { data } = await sb.auth.getUser();
  const user = data.user;
  if (!user) return NextResponse.redirect(new URL("/login", request.url), 303);
  const verifier = readAttempt(request.cookies.get(GMAIL_STATE_COOKIE)?.value, user.id, cfg.key, state);
  if (!verifier || !code) return back(request, "error");

  const tokens = await exchangeCode(cfg, code, verifier).catch(() => null);
  if (!tokens) return back(request, "error");
  if (!scopeIsReadOnly(tokens.scope)) {
    await revokeToken(tokens.refreshToken);
    return back(request, "scope");
  }
  const address = await gmailAddress(tokens.accessToken).catch(() => null);
  const saved = await sb.rpc("mail_gmail_save", { p_address: address, p_token_sealed: sealToken(tokens, user.id, cfg.key) });
  if (saved.error) {
    await revokeToken(tokens.refreshToken);
    logEvent("warn", "mail.gmail.save_refused", { code: saved.error.code ?? null });
    // Les codes de la 177 : KG001 = plus de place ; 42501 = sans abonnement (ou sans session).
    return back(request, saved.error.code === "KG001" ? "full" : saved.error.code === "42501" ? "paywall" : "error");
  }
  logEvent("info", "mail.gmail.connected", {});
  return back(request, "connected");
}
