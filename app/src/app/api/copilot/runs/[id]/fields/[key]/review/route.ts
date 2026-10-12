/** Copilote — `POST /api/copilot/runs/:id/fields/:key/review` : « ok », le champ est relu (la clé se lit dans l'adresse). */
import { reviewField } from "@/lib/copilot-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string; key: string }> };

export async function POST(request: Request, { params }: Context): Promise<Response> {
  return reviewField(request, (await params).id);
}
