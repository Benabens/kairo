/** Copilote — `GET /api/copilot/runs?live=1[&batch=<id>]` : les remplissages à reprendre. */
import { listRuns } from "@/lib/copilot-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request): Promise<Response> {
  return listRuns(request);
}
