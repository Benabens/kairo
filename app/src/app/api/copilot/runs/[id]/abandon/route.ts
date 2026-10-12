/** Copilote — `POST /api/copilot/runs/:id/abandon` : remplissage fermé par la personne (terminal). */
import { abandonRun } from "@/lib/copilot-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context): Promise<Response> {
  return abandonRun(request, (await params).id);
}
