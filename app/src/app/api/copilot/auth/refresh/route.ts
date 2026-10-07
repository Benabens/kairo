/** Copilote — `POST /api/copilot/auth/refresh` : une session fraîche contre le jeton de rafraîchissement. */
import { authRefresh } from "@/lib/copilot-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function POST(request: Request): Promise<Response> {
  return authRefresh(request);
}
