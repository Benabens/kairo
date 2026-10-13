/** Copilote — `POST /api/copilot/runs/:id/fields/:key/retain` : « retenir pour mes prochaines candidatures » (la clé se lit dans l'adresse). */
import { retainField } from "@/lib/copilot-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string; key: string }> };

export async function POST(request: Request, { params }: Context): Promise<Response> {
  return retainField(request, (await params).id);
}
