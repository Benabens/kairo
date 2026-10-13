/** Copilote — `GET /api/copilot/documents/<type>` : un lien court vers le document du compte. */
import { getDocument } from "@/lib/copilot-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ kind: string }> }): Promise<Response> {
  return getDocument(request, (await params).kind);
}
