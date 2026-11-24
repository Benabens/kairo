/**
 * POST /api/lecture/<nom> — une lecture de la liste fermée de `lib/reads.ts`, sous la session du
 * compte (les fonctions vérifient elles-mêmes qui appelle). Même origine exigée ; arguments = un
 * tableau JSON, validés par la fonction comme pour son action. Jamais mise en cache.
 */
import { isReadName, READS } from "@/lib/reads";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BYTES = 16_384;
const NO_STORE = { "cache-control": "no-store" };

/** L'en-tête Origin (posé par le navigateur, non falsifiable depuis une page) désigne l'hôte servi. */
function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export async function POST(request: Request, { params }: { params: Promise<{ nom: string }> }): Promise<Response> {
  if (!sameOrigin(request)) return new Response(null, { status: 403 });
  const { nom } = await params;
  if (!isReadName(nom)) return new Response(null, { status: 404 });
  const raw = await request.text();
  if (raw.length > MAX_BYTES) return new Response(null, { status: 413 });
  let args: unknown;
  try {
    args = raw ? JSON.parse(raw) : [];
  } catch {
    return new Response(null, { status: 400 });
  }
  if (!Array.isArray(args)) return new Response(null, { status: 400 });
  const read = READS[nom] as (...a: unknown[]) => Promise<unknown>;
  try {
    return Response.json((await read(...args)) ?? null, { headers: NO_STORE });
  } catch (err) {
    console.warn(`[kairo/lecture] ${nom} :`, err instanceof Error ? err.message : err);
    return new Response(null, { status: 500, headers: NO_STORE });
  }
}
