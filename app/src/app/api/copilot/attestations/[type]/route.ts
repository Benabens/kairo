/** Copilote — `PUT /api/copilot/attestations/:type` : le choix de la personne pour un type de case. */
import { setAttestationChoice } from "@/lib/copilot-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ type: string }> };

export async function PUT(request: Request, { params }: Context): Promise<Response> {
  return setAttestationChoice(request, (await params).type);
}
