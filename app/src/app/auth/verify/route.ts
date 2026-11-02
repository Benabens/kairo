/**
 * Bouton « Se connecter » de `/auth/confirm` : le SEUL endroit qui consomme le jeton d'un lien
 * d'e-mail (lib/auth-link.ts). POST de même origine seulement ; aucun GET (Next répond 405) : un
 * antivirus de messagerie qui suit le lien n'arrive jamais ici.
 *
 * Deux formes de lien : `token_hash` (nos gabarits, `supabase/templates/`, valable dans n'importe
 * quel navigateur) → verifyOtp ; `code` (ancienne forme PKCE) → exchange, dans le navigateur qui a
 * demandé le lien. Ensuite : verrou d'inscription et source (lib/auth-session.ts), retour vers le
 * consentement OAuth en attente ou `next` sûr, sinon l'accueil — le paywall se joue au middleware.
 * Toutes les réponses sont des 303 : le navigateur suit en GET, jamais un second POST.
 */
import { NextResponse, type NextRequest } from "next/server";
import { ATTRIBUTION_COOKIE } from "@/lib/attribution";
import { afterSignIn, linkFailure, readEmailLink, sameOriginPost } from "@/lib/auth-link";
import { admitEmailSession } from "@/lib/auth-session";
import { logEvent } from "@/lib/log";
import { CONSENT_RETURN_COOKIE } from "@/lib/oauth-consent";
import { createServerSupabase } from "@/lib/supabase-server";

/** 303 vers un chemin de l'app, en adresse relative : l'hôte reste celui que le navigateur a joint. */
function to(path: string): NextResponse {
  return new NextResponse(null, { status: 303, headers: { Location: path, "Cache-Control": "no-store" } });
}

export async function POST(request: NextRequest) {
  if (!sameOriginPost(request.headers)) return new NextResponse("Requête refusée.", { status: 403 });

  const form = await request.formData().catch(() => null);
  const link = form ? readEmailLink(form) : null;
  if (!link) return to("/login?error=invalid");

  const supabase = await createServerSupabase();
  const { data, error } = link.tokenHash
    ? await supabase.auth.verifyOtp({ type: link.type, token_hash: link.tokenHash })
    : await supabase.auth.exchangeCodeForSession(link.code ?? "");
  if (error) {
    const reason = linkFailure(error);
    // Ni le jeton ni l'adresse : le statut et le code suffisent au diagnostic.
    logEvent("warn", "login.link_refused", { status: error.status, code: error.code, reason, form: link.tokenHash ? "token_hash" : "code" });
    return to(`/login?error=${reason}`);
  }

  const cookies = request.cookies;
  if (!(await admitEmailSession(supabase, data.user, cookies.get(ATTRIBUTION_COOKIE)?.value))) {
    return to("/login?error=forbidden");
  }
  const response = to(afterSignIn(cookies.get(CONSENT_RETURN_COOKIE)?.value, link.next));
  response.cookies.delete(CONSENT_RETURN_COOKIE);
  response.cookies.delete(ATTRIBUTION_COOKIE);
  return response;
}
