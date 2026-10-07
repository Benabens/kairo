/** Copilote — `POST /api/copilot/runs/:id/submitted` : confirmation vue, candidature envoyée, mesure par champ. */
import { postSubmitted } from "@/lib/copilot-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context): Promise<Response> {
  return postSubmitted(request, (await params).id);
}
