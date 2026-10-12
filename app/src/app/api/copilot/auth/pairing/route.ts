/** Copilote — `POST /api/copilot/auth/pairing` : un code d'appairage pour le compte connecté au site. */
import { pairingStart } from "@/lib/copilot-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function POST(request: Request): Promise<Response> {
  return pairingStart(request);
}
