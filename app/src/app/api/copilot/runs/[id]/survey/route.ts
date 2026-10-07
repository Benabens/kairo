/** Copilote — `POST /api/copilot/runs/:id/survey` : le relevé d'une étape, déposé pour le cerveau. */
import { postSurvey } from "@/lib/copilot-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context): Promise<Response> {
  return postSurvey(request, (await params).id);
}
