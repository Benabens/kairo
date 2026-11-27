/**
 * Garde d'authentification globale. Toute la logique (tolérante au clock skew,
 * défensive, jamais de 500) vit dans `updateSession` — cf. supabase-middleware.ts.
 */
import { NextResponse, type NextRequest } from "next/server";
import { canonicalRedirect, legacyHosts } from "@/lib/canonical-host";
import { siteUrl } from "@/lib/site-url";
import { updateSession } from "@/lib/supabase-middleware";

export async function middleware(request: NextRequest) {
  // Ancienne adresse → adresse principale, avant toute lecture de session
  // (inerte tant que KAIRO_LEGACY_HOSTS est vide — cf. lib/canonical-host.ts).
  const moved = canonicalRedirect({
    host: request.headers.get("host"),
    method: request.method,
    pathname: request.nextUrl.pathname,
    search: request.nextUrl.search,
    siteUrl: siteUrl(),
    legacy: legacyHosts(),
  });
  if (moved) return NextResponse.redirect(moved, 308);
  return updateSession(request);
}

export const config = {
  // Tout sauf les assets statiques (le manifest et les logos restent publics) et les routes de Vercel
  // (`/_vercel/insights/*` : script et envois de la mesure d'audience, lib/analytics.ts). Vercel les sert
  // déjà avant le middleware (vérifié le 18/10) ; l'exclusion garantit qu'un visiteur sans session n'y
  // serait jamais renvoyé vers /login.
  matcher: [
    "/((?!_next/static|_next/image|_vercel/|favicon\\.ico|manifest\\.webmanifest|logo/|og/|apple-touch-icon).*)",
  ],
};
