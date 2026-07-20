/**
 * Garde d'authentification globale. Toute la logique (tolérante au clock skew,
 * défensive, jamais de 500) vit dans `updateSession` — cf. supabase-middleware.ts.
 */
import type { NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase-middleware";

export async function middleware(request: NextRequest) {
  return updateSession(request);
}

export const config = {
  // Tout sauf les assets statiques (le manifest et les logos restent publics).
  matcher: [
    "/((?!_next/static|_next/image|favicon\\.ico|manifest\\.webmanifest|logo/|apple-touch-icon).*)",
  ],
};
