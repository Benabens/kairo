/**
 * Primitives d'authentification partagées (middleware, route de purge, couche
 * données serveur). Règle d'or : une erreur d'auth ne doit JAMAIS produire un
 * 500 — elle est traitée comme « non authentifié » → purge + redirection login.
 */
import { NextResponse, type NextRequest } from "next/server";

/** Préfixes toujours accessibles, même avec un cookie de session corrompu. */
// /api/billing/webhook : appelé par Stripe sans session — sa protection est la signature
// (STRIPE_WEBHOOK_SECRET) vérifiée dans la route, pas le cookie.
// /api/client-error : relais des erreurs d'écran (une erreur peut survenir sur /login) —
// même origine exigée et volume borné dans la route.
// /robots.txt : lu par les moteurs sans session (app/robots.ts : rien d'indexable hors /login et /legal).
// /api/mail/inbound : appelé par Resend sans session (adresse de suivi, migration 156) — sa
// protection est la signature Svix (RESEND_INBOUND_WEBHOOK_SECRET) vérifiée dans la route.
// /mcp (+ /mcp.md, /llms.txt, /.well-known/mcp/) : « Kairo dans ton assistant », pages statiques
// sans aucune donnée du compte, lues AVANT d'avoir un compte, par une personne ou un assistant
// (annuaire de connecteurs, lien partagé). /aide/claude, l'ancienne adresse, y redirige (next.config).
// Le reste de /aide exige la session.
// /desinscription + /api/alerts/unsubscribe : « Ne plus recevoir » du résumé du jour, depuis
// l'e-mail, sans connexion (RFC 8058). Leur protection est la signature du lien (KAIRO_UNSUB_SECRET,
// lib/unsubscribe.ts) ; la page ne fait rien au GET, seul un POST éteint l'e-mail.
export const PUBLIC_PREFIXES = [
  "/login", "/auth", "/legal", "/fr/legal", "/mcp", "/mcp.md", "/llms.txt", "/.well-known/mcp", "/aide/claude",
  "/api/billing/webhook", "/api/mail/inbound", "/api/client-error", "/robots.txt",
  "/desinscription", "/api/alerts/unsubscribe",
  // Surveillance (docs/OBSERVABILITY.md) : sonde sans base, webhook Railway à secret.
  "/api/health", "/api/ops/railway",
] as const;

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

/**
 * Vrai si l'erreur est celle d'un jeton VALIDE rejeté par PostgREST pour cause
 * de décalage d'horloge entre Supabase Auth et PostgREST : « JWT issued at
 * future » (PGRST303). Constaté en prod le 25/09/2026 à 22:25:06 — 2 s après
 * un rafraîchissement réussi, 1 requête sur 12 refusée avec le même jeton.
 * Cette erreur se résout seule en 1 à 3 s : elle se RÉESSAIE, elle ne se
 * purge pas.
 */
export function isClockSkewError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err ?? "")).toLowerCase();
  return (
    msg.includes("issued at future") ||
    msg.includes("issued in the future") ||
    msg.includes("not yet valid") ||
    msg.includes("pgrst303")
  );
}

/**
 * Vrai si l'échec d'auth est TRANSITOIRE (réseau, 5xx de Supabase) : la
 * session n'est pas morte, seuls les cookies permettent de la rafraîchir plus
 * tard — il ne faut donc jamais les purger sur ce type d'erreur.
 */
export function isTransientAuthError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { name?: unknown; status?: unknown; message?: unknown };
  if (e.name === "AuthRetryableFetchError") return true;
  if (typeof e.status === "number" && e.status >= 500) return true;
  const msg = typeof e.message === "string" ? e.message.toLowerCase() : "";
  return (
    msg.includes("fetch failed") ||
    msg.includes("network") ||
    msg.includes("timeout") ||
    msg.includes("timed out") ||
    msg.includes("econnreset") ||
    msg.includes("econnrefused") ||
    msg.includes("enotfound") ||
    msg.includes("socket hang up")
  );
}
