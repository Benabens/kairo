/**
 * POST /lecture/<nom> — une lecture de la liste fermée de `lib/read-registry.ts`, sous la session du
 * compte (les fonctions vérifient elles-mêmes qui appelle). Même origine exigée ; arguments = un
 * tableau JSON, validés par la fonction comme pour son action. Jamais mise en cache. Une erreur
 * remonte telle quelle : 500 sans corps, journalisée par `onRequestError` (instrumentation.ts).
 *
 * Hors de `/api/*` exprès : ces lectures remplacent des actions serveur (POST sur l'adresse de la
 * page), que la règle du pare-feu « POST /api/* 60 par minute » ne comptait pas ; ouvrir une fiche en
 * fait quatre. Même exposition qu'avant : session, paywall (402), même origine (docs/ABUSE-LIMITS.md).
 */
import { isReadName, READS } from "@/lib/read-registry";
import { sameOrigin } from "@/lib/same-origin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BYTES = 16_384;

export async function POST(request: Request, { params }: { params: Promise<{ nom: string }> }): Promise<Response> {
  if (!sameOrigin(request)) return new Response(null, { status: 403 });
  const { nom } = await params;
  if (!isReadName(nom)) return new Response(null, { status: 404 });
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BYTES) return new Response(null, { status: 413 });
  const raw = await request.text();
  if (Buffer.byteLength(raw) > MAX_BYTES) return new Response(null, { status: 413 });
  let args: unknown;
  try {
    args = raw ? JSON.parse(raw) : [];
  } catch {
    return new Response(null, { status: 400 });
  }
  if (!Array.isArray(args)) return new Response(null, { status: 400 });
  const read = READS[nom] as (...a: unknown[]) => Promise<unknown>;
  return Response.json((await read(...args)) ?? null, { headers: { "cache-control": "no-store" } });
}
