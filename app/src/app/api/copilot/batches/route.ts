/** Copilote — `POST /api/copilot/batches` : crée un lot et ses remplissages. */
import { postBatch } from "@/lib/copilot-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function POST(request: Request): Promise<Response> {
  return postBatch(request);
}
