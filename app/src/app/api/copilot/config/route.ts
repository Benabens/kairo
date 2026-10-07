/** Copilote — `GET /api/copilot/config` : version minimale de l'extension et coupe-circuit. */
import { getConfig } from "@/lib/copilot-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request): Promise<Response> {
  return getConfig(request);
}
