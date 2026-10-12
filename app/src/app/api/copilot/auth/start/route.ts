/** Copilote — `POST /api/copilot/auth/start` : envoie le code de connexion de l'extension (sans session). */
import { authStart } from "@/lib/copilot-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function POST(request: Request): Promise<Response> {
  return authStart(request);
}
