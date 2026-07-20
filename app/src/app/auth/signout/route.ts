/**
 * Déconnexion / purge de session. Point de sortie unique quand un token doit
 * être invalidé : bouton « Se déconnecter » de la sidebar, ET rattrapage
 * serveur quand une lecture échoue sur un token illisible (clock skew, expiré).
 *
 * Supprime tous les cookies `sb-*` et redirige vers /login — ce qui casse tout
 * risque de boucle : après purge, le middleware ne voit plus de session et
 * laisse /login s'afficher.
 */
import { NextResponse, type NextRequest } from "next/server";
import { purgeSupabaseCookies } from "@/lib/auth-guard";

function signOut(request: NextRequest): NextResponse {
  const url = request.nextUrl.clone();
  url.pathname = "/login";
  // Message affiché sur /login (sauf si une raison plus précise est déjà passée).
  url.search = url.searchParams.has("error") ? url.search : "?error=session";
  const response = NextResponse.redirect(url);
  purgeSupabaseCookies(request, response);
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
