/**
 * Échéances — le bilan collé part en file pour sa lecture (job `agenda_extract`, migration 161).
 *
 * Aucune IA n'est appelée ici (règle du dépôt) : la route met le bilan en file et rend
 * l'identifiant du job ; le worker du compte le lit (le Mac du propriétaire sur son abonnement,
 * le worker Railway pour tout autre compte, quota vérifié avant l'appel) et l'écran suit sa
 * lecture par `GET /api/agenda/bilan/[id]`. La cadence est bornée en base (`agenda_job`, 20 par
 * heure). Rien du bilan n'est journalisé.
 *
 * Démo (sans Supabase) : pas de worker — la route rend `demo`, et la lecture du bilan d'exemple.
 */
import { NextResponse, type NextRequest } from "next/server";
import { BilanQueueError, enqueueBilan } from "@/lib/agenda/bilan-server";
import { logEvent } from "@/lib/log";
import { captureSession } from "@/lib/reseau/capture-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_TEXT = 8000;

const REFUSED: Record<BilanQueueError["code"], { status: number; error: string }> = {
  busy: { status: 429, error: "Trop de bilans lus en une heure. Réessaie dans un moment." },
  invalid: { status: 400, error: "Bilan vide ou trop long (8 000 caractères au plus)." },
  unavailable: { status: 503, error: "La lecture d'un bilan n'est pas encore disponible. Ajoute tes échéances à la main en attendant." },
  error: { status: 503, error: "Le bilan n'a pas pu partir en lecture. Réessaie dans un instant." },
};

export async function POST(request: NextRequest) {
  const session = await captureSession(request);
  if (session instanceof NextResponse) return session;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Requête illisible." }, { status: 400 });
  }
  const text = typeof (body as { text?: unknown })?.text === "string" ? (body as { text: string }).text.trim() : "";
  if (!text) return NextResponse.json({ error: "Colle d'abord ton bilan." }, { status: 400 });
  if (text.length > MAX_TEXT) return NextResponse.json({ error: REFUSED.invalid.error }, { status: 400 });
  if (!session.sb) return NextResponse.json({ id: "demo" });
  try {
    return NextResponse.json({ id: await enqueueBilan(session.sb, text) });
  } catch (err) {
    const code = err instanceof BilanQueueError ? err.code : "error";
    logEvent(code === "busy" ? "info" : "warn", "agenda.bilan.not_queued", { code });
    return NextResponse.json({ error: REFUSED[code].error }, { status: REFUSED[code].status });
  }
}
