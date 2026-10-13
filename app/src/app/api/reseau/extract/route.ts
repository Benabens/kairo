/**
 * Capture — note en vrac → brouillon de validation (rien n'est écrit ici).
 *
 * Exception documentée (docs/LLM-ROUTING.md) : cette route appelle Gemini EN
 * DIRECT, parce que la Capture exige une réponse immédiate — pour le PROPRIÉTAIRE
 * (reconnu par la base) seulement : sa clé, son coût.
 * Ordre (`lib/reseau/capture-read.ts`) : notification LinkedIn courte → lecture
 * déterministe ; sinon Gemini ; Gemini muet, ou compte sans Gemini → fiche minimale
 * rendue tout de suite ET note mise en file (`llm_job` « capture_extract », migration
 * 115) : le worker du compte la lit — le Mac du propriétaire sur son abonnement, le
 * worker Railway pour tout autre compte, quota vérifié avant l'appel — et l'écran se
 * complète en suivant `GET /api/reseau/extract/[id]`. Jamais d'autre IA appelée d'ici.
 */
import { NextResponse, type NextRequest } from "next/server";
import { isOwner } from "@/lib/owner";
import { readCapture } from "@/lib/reseau/capture-read";
import { captureSession, enqueueCaptureJob, loadCaptureNetwork } from "@/lib/reseau/capture-server";
import { captureCompletion, captureLlmConfigured } from "@/lib/reseau/llm";
import { rateLimit, tooManyRequests } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Chaîne Gemini : 35 s au plus (CAPTURE_BUDGET_MS) ; accès, contacts et mise en file autour.
export const maxDuration = 60;

const MAX_NOTE = 6000;

const PARIS_DAY = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" });
const PARIS_LONG = new Intl.DateTimeFormat("fr-FR", { dateStyle: "full", timeZone: "Europe/Paris" });

export async function POST(request: NextRequest) {
  const session = await captureSession(request);
  if (session instanceof NextResponse) return session;
  const { sb, devBypass } = session;
  // Sans Supabase (démo) ou en bypass dev : comme le propriétaire. Sinon Gemini suit le compte.
  let owner = true;
  if (!devBypass && sb) {
    owner = await isOwner(sb);
    // Cadence bornée par compte (migration 071) : la route lit le réseau du compte et
    // peut coûter un appel Gemini ou un job.
    const limit = await rateLimit(sb, "capture");
    if (!limit.allowed) return tooManyRequests(limit.retryAfter);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Requête illisible." }, { status: 400 });
  }
  const note = typeof (body as { text?: unknown })?.text === "string" ? (body as { text: string }).text.trim() : "";
  if (!note) return NextResponse.json({ error: "Note vide." }, { status: 400 });
  if (note.length > MAX_NOTE) return NextResponse.json({ error: "Note trop longue (6 000 caractères au plus)." }, { status: 400 });

  const network = await loadCaptureNetwork(sb);
  const now = new Date();
  const reading = await readCapture({
    note,
    ...network,
    todayIso: PARIS_DAY.format(now),
    todayLabel: PARIS_LONG.format(now),
    gemini: owner && captureLlmConfigured() ? captureCompletion : null,
    enqueue: sb ? (text, context) => enqueueCaptureJob(sb, text, context) : null,
  });
  return NextResponse.json(reading);
}
