/**
 * Déconnexion / purge de session. Point de sortie unique quand un token doit
 * être invalidé : bouton « Se déconnecter » de la sidebar, ET rattrapage
 * serveur quand une lecture échoue sur un token réellement mort
 * (`/auth/signout?error=session`, posé par data-server).
 *
 * Supprime tous les cookies `sb-*` et redirige vers /login — ce qui casse tout
 * risque de boucle : après purge, le middleware ne voit plus de session et
 * laisse /login s'afficher. Sans `?error=…`, c'est une déconnexion voulue :
 * aucun message d'erreur (avant, elle affichait à tort « Session expirée »).
 */
import { NextResponse, type NextRequest } from "next/server";
import { purgeSupabaseCookies } from "@/lib/auth-guard";
import { VIEW_AS_COOKIE_LOCAL, VIEW_AS_COOKIE_SECURE } from "@/lib/view-as-core";

function signOut(request: NextRequest): NextResponse {
  const url = request.nextUrl.clone();
  url.pathname = "/login";
  url.search = url.searchParams.has("error") ? `?error=${url.searchParams.get("error")}` : "";
  const response = NextResponse.redirect(url);
  purgeSupabaseCookies(request, response);
  // Une vue lecture seule ouverte (administration) se referme avec la session.
  for (const name of [VIEW_AS_COOKIE_SECURE, VIEW_AS_COOKIE_LOCAL]) {
    if (request.cookies.has(name)) response.cookies.set(name, "", { httpOnly: true, secure: name === VIEW_AS_COOKIE_SECURE, sameSite: "strict", path: "/", maxAge: 0 });
  }
  return response;
}

// GET : atteint par redirection serveur (data-server) ou navigation directe.
export function GET(request: NextRequest): NextResponse {
  return signOut(request);
}

// POST : déclenchement explicite depuis l'UI.
export function POST(request: NextRequest): NextResponse {
  return signOut(request);
}
