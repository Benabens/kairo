/** Copilote — `PUT /api/copilot/runs/:id/fields/:key` : une correction de la personne (la clé se lit dans l'adresse). */
import { putField } from "@/lib/copilot-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string; key: string }> };

export async function PUT(request: Request, { params }: Context): Promise<Response> {
  return putField(request, (await params).id);
}
