/**
 * Garde d'authentification (chantier 1) : toutes les routes exigent une session
 * Supabase valide, sauf /login et /auth/*. Rafraîchit aussi la session (cookies)
 * à chaque requête, comme recommandé par @supabase/ssr.
 *
 * Sans variables d'env Supabase (mode fixtures), l'app reste ouverte : rien à
 * protéger, il n'y a pas de base.
 */
import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

const PUBLIC_PREFIXES = ["/login", "/auth"];

export async function middleware(request: NextRequest) {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) return NextResponse.next();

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

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const path = request.nextUrl.pathname;
  const isPublic = PUBLIC_PREFIXES.some((p) => path === p || path.startsWith(`${p}/`));

  // Défense en profondeur : une session existante dont l'adresse n'est pas
  // l'adresse autorisée est détruite (le trigger DB bloque déjà les signups).
  const allowed = (process.env.ALLOWED_EMAIL ?? "").trim().toLowerCase();
  if (user && allowed && (user.email ?? "").toLowerCase() !== allowed) {
    await supabase.auth.signOut();
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "?error=forbidden";
    return NextResponse.redirect(url);
  }

  if (!user && !isPublic) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    return NextResponse.redirect(url);
  }

  if (user && path === "/login") {
    const url = request.nextUrl.clone();
    url.pathname = "/";
    url.search = "";
    return NextResponse.redirect(url);
  }

  return response;
}

export const config = {
  // Tout sauf les assets statiques (le manifest et les logos restent publics).
  matcher: [
    "/((?!_next/static|_next/image|favicon\\.ico|manifest\\.webmanifest|logo/|apple-touch-icon).*)",
  ],
};
