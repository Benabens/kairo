/** Copilote — `GET /api/copilot/auth/pairings` : les extensions connectées à ce compte. */
import { listPairings } from "@/lib/copilot-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request): Promise<Response> {
  return listPairings(request);
}
