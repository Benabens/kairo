/**
 * Sortie de la vue lecture seule (formulaire POST du bandeau et de /admin). Le cookie part toujours ;
 * la fermeture s'inscrit au journal quand c'est bien le propriétaire (RPC gardée, migration 241).
 * Le middleware laisse passer ce seul POST pendant une vue (lib/view-as-core.ts).
 */
import { NextResponse, type NextRequest } from "next/server";
import { ownerClient } from "@/lib/admin/server";
import { parseViewAs, secureRequest, viewAsCookieName } from "@/lib/view-as-core";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  // Un formulaire d'un autre site n'a rien à fermer ici.
  const origin = request.headers.get("origin");
  if (origin && origin !== request.nextUrl.origin) return new NextResponse(null, { status: 403 });
  const secure = secureRequest(request.headers.get("x-forwarded-proto"), request.headers.get("host"));
  const name = viewAsCookieName(secure);
  const view = parseViewAs(request.cookies.get(name)?.value);
  const sb = view ? await ownerClient() : null;
  if (sb && view) await sb.rpc("admin_view_as_stop", { p_user: view.userId });
  const back = sb && view ? `/admin/comptes/${view.userId}` : "/";
  const response = NextResponse.redirect(new URL(back, request.nextUrl.origin), 303);
  response.cookies.set(name, "", { httpOnly: true, secure, sameSite: "strict", path: "/", maxAge: 0 });
  return response;
}
