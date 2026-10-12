/** Copilote — `GET /api/copilot/runs/:id/fields?after=<version>` : les champs, si le dossier a changé. */
import { getFields } from "@/lib/copilot-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Context): Promise<Response> {
  return getFields(request, (await params).id);
}
