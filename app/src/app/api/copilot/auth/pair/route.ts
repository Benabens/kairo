/** Copilote — `POST /api/copilot/auth/pair` : le code d'appairage contre la session de l'extension (sans session). */
import { authPair } from "@/lib/copilot-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function POST(request: Request): Promise<Response> {
  return authPair(request);
}
