/**
 * Primitives d'authentification partagées (middleware, route de purge, couche
 * données serveur). Règle d'or : une erreur d'auth ne doit JAMAIS produire un
 * 500 — elle est traitée comme « non authentifié » → purge + redirection login.
 */
import { NextResponse, type NextRequest } from "next/server";

/** Préfixes toujours accessibles, même avec un cookie de session corrompu. */
export const PUBLIC_PREFIXES = ["/login", "/auth"] as const;

/** Préfixe des cookies de session posés par @supabase/ssr (chunkés `.0`, `.1`…). */
const SUPABASE_COOKIE_PREFIX = "sb-";

export function isPublicPath(pathname: string): boolean {
  return PUBLIC_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/** Adresse unique autorisée (verrou applicatif, doublé du trigger DB migration 003/005). */
export function allowedEmail(): string {
  return (process.env.ALLOWED_EMAIL ?? "").trim().toLowerCase();
}

/**
 * Vrai si l'erreur ressemble à un problème de token/session — qu'elle vienne
 * de l'auth (GoTrue), de la vérification locale du JWT, ou de PostgREST (RLS,
 * ex. le fameux « JWT issued at future » du décalage d'horloge). Sur ces
 * erreurs on déconnecte proprement au lieu de crasher.
 */
export function isAuthLikeError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err ?? "")).toLowerCase();
  if (!msg) return false;
  return (
    msg.includes("jwt") ||
    msg.includes("issued at future") ||
    msg.includes("issued in the future") ||
    msg.includes("token is expired") ||
    msg.includes("token expired") ||
    msg.includes("expired token") ||
    msg.includes("not yet valid") ||
    msg.includes("invalid claim") ||
    msg.includes("invalid signature") ||
    msg.includes("jwserror") ||
    msg.includes("pgrst301") || // PostgREST : JWT invalide / expiré
    msg.includes("pgrst302") || // PostgREST : anonyme non autorisé
    msg.includes("unauthorized") ||
    msg.includes("bad_jwt") ||
    msg.includes("no api key") ||
    msg.includes("session")
  );
}

/** Supprime les cookies de session Supabase d'une réponse (purge du token invalide). */
export function purgeSupabaseCookies(request: NextRequest, response: NextResponse): void {
  for (const cookie of request.cookies.getAll()) {
    if (cookie.name.startsWith(SUPABASE_COOKIE_PREFIX)) {
      response.cookies.delete(cookie.name);
    }
  }
}

/** Redirection vers une route interne, en purgeant optionnellement la session. */
export function redirectTo(
  request: NextRequest,
  path: string,
  opts: { search?: string; purge?: boolean } = {},
): NextResponse {
  const url = request.nextUrl.clone();
  url.pathname = path;
  url.search = opts.search ?? "";
  const response = NextResponse.redirect(url);
  if (opts.purge) purgeSupabaseCookies(request, response);
  return response;
}
