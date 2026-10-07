/** Copilote — `POST /api/copilot/auth/verify` : le code à 6 chiffres contre une session (sans session). */
import { authVerify } from "@/lib/copilot-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function POST(request: Request): Promise<Response> {
  return authVerify(request);
}
