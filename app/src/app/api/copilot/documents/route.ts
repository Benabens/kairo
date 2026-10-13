/** Copilote — `GET /api/copilot/documents` : ce que le compte a déposé (CV, relevé de notes). */
import { listDocuments } from "@/lib/copilot-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request): Promise<Response> {
  return listDocuments(request);
}
