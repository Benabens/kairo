/** Copilote — `POST /api/copilot/auth/logout` : l'extension ferme sa propre session. */
import { authLogout } from "@/lib/copilot-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function POST(request: Request): Promise<Response> {
  return authLogout(request);
}
