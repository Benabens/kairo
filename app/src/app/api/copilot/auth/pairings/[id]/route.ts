/** Copilote — `DELETE /api/copilot/auth/pairings/:id` : déconnecte une extension de ce compte. */
import { revokePairing } from "@/lib/copilot-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function DELETE(request: Request, { params }: Context): Promise<Response> {
  return revokePairing(request, (await params).id);
}
