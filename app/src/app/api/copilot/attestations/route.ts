/** Copilote — `GET /api/copilot/attestations` : les règles de cases de consentement du compte, par type. */
import { listAttestationChoices } from "@/lib/copilot-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request): Promise<Response> {
  return listAttestationChoices(request);
}
