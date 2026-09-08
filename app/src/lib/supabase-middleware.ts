/**
 * `updateSession` — garde d'auth du middleware, pattern officiel @supabase/ssr.
 *
 * Points clés :
 * - `getClaims()` (et non `getUser()`) : vérification locale signature + exp,
 *   SANS contrôle d'`iat` → tolérante au décalage d'horloge (clock skew) entre
 *   Vercel (UTC) et Supabase. C'est le contrôle recommandé par la doc.
 * - Toute erreur d'auth (token illisible, expiré, réseau…) est ATTRAPÉE : on
 *   considère l'utilisateur déconnecté, jamais d'exception non gérée → jamais
 *   de 500. Les routes publiques restent accessibles même cookie corrompu.
 * - Le rafraîchissement de token (cookies) est propagé via `request.cookies.set`
 *   puis réécrit sur la réponse, comme l'exige le SSR.
 */
import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { allowedEmail, isPublicPath, purgeSupabaseCookies, redirectTo } from "./auth-guard";
import { devAuthEnabled } from "./dev-auth";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

export async function updateSession(request: NextRequest): Promise<NextResponse> {
  // Bypass dev local (DEV_SKIP_AUTH) : laisse passer TOUTES les routes sans
  // exiger de session. Impossible en production, et uniquement si la requête
  // vient d'un hôte local (cf. devAuthEnabled) : exposé sur le réseau, l'auth
  // normale s'applique.
  if (devAuthEnabled(request.headers.get("host"))) return NextResponse.next({ request });

  // Sans config Supabase (mode démo/fixtures), il n'y a rien à protéger.
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) return NextResponse.next({ request });

  const path = request.nextUrl.pathname;

  // Les routes /auth/* (callback magic link, purge) gèrent elles-mêmes leurs
  // cookies : on ne les rafraîchit pas ici pour ne pas ré-poser un token qu'une
  // route de déconnexion vient de supprimer.
  if (path.startsWith("/auth/")) return NextResponse.next({ request });

  let response = NextResponse.next({ request });
  const supabase = createServerClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (cookiesToSet) => {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options),
        );
      },
    },
  });

  // IMPORTANT : rien entre createServerClient et getClaims (recommandation SSR).
  let email: string | null = null;
  let authErrored = false;
  try {
    const { data, error } = await supabase.auth.getClaims();
    if (error) authErrored = true;
    else {
      const claimEmail = (data?.claims as { email?: unknown } | undefined)?.email;
      email = typeof claimEmail === "string" ? claimEmail.toLowerCase() : null;
    }
  } catch {
    // Token illisible / réseau / clock skew extrême → traité comme déconnecté.
    authErrored = true;
  }

  const isAuthed = email !== null;
  const isPublic = isPublicPath(path);

  // Verrou d'allowlist : une session dont l'adresse n'est pas l'adresse
  // autorisée est purgée (le trigger DB bloque déjà la création du compte).
  const allowed = allowedEmail();
  if (isAuthed && allowed && email !== allowed) {
    return redirectTo(request, "/login", { search: "?error=forbidden", purge: true });
  }

  if (!isAuthed && !isPublic) {
    // Protégé sans session valide → login. On purge si un cookie de session
    // était présent mais invalide (token expiré, corrompu, clock skew).
    return redirectTo(request, "/login", { purge: authErrored });
  }

  if (isAuthed && path === "/login") {
    return redirectTo(request, "/");
  }

  // Défensif : si l'auth a échoué sur une route publique avec un cookie présent,
  // on nettoie au passage pour éviter des tentatives répétées.
  if (authErrored && isPublic) purgeSupabaseCookies(request, response);

  return response;
}
