/** Copilote — `/api/copilot/runs/:id` : la vue du panneau (GET), l'avancement de l'extension (PATCH). */
import { getRun, patchRun } from "@/lib/copilot-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Context): Promise<Response> {
  return getRun(request, (await params).id);
}

export async function PATCH(request: Request, { params }: Context): Promise<Response> {
  return patchRun(request, (await params).id);
}
