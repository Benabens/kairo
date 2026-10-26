/**
 * Échéances — l'écran suit le bilan qu'il a mis en file (job `agenda_extract`, migration 161).
 *
 * GET    : où en est le job — en attente, lu (la lecture brute : l'écran vérifie chaque citation
 *          dans le texte qu'il a gardé et calcule les dates, lib/agenda/bilan.ts), ou échoué avec
 *          une raison que la personne comprend.
 * DELETE : l'écran n'attend plus (lecture reçue, délai passé, boîte fermée) : le job est annulé
 *          s'il était en file, et le bilan comme sa lecture sont effacés de sa ligne.
 *
 * Aucune IA n'est appelée ici ; la RLS ne montre à un compte que ses jobs.
 */
import { NextResponse, type NextRequest } from "next/server";
import { DEMO_READING } from "@/lib/agenda/demo";
import { closeBilanJob, readBilanJob } from "@/lib/agenda/bilan-server";
import { logEvent } from "@/lib/log";
import { captureSession } from "@/lib/reseau/capture-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Context = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, { params }: Context) {
  const session = await captureSession(request);
  if (session instanceof NextResponse) return session;
  const { id } = await params;
  if (!session.sb) return id === "demo" ? NextResponse.json({ status: "done", reading: DEMO_READING }) : NextResponse.json({ error: "Lecture introuvable." }, { status: 404 });
  if (!UUID.test(id)) return NextResponse.json({ error: "Lecture introuvable." }, { status: 404 });
  try {
    return NextResponse.json(await readBilanJob(session.sb, id));
  } catch (err) {
    logEvent("error", "agenda.bilan.unreadable", { why: err instanceof Error ? err.message : "inconnu" });
    return NextResponse.json({ error: "Lecture indisponible." }, { status: 503 });
  }
}

export async function DELETE(request: NextRequest, { params }: Context) {
  const session = await captureSession(request);
  if (session instanceof NextResponse) return session;
  const { id } = await params;
  if (!session.sb || !UUID.test(id)) return new NextResponse(null, { status: 204 });
  try {
    await closeBilanJob(session.sb, id);
  } catch (err) {
    // Rien à dire à la personne : le ménage du worker (`agenda_job_purge`) repassera.
    logEvent("warn", "agenda.bilan.not_closed", { why: err instanceof Error ? err.message : "inconnu" });
  }
  return new NextResponse(null, { status: 204 });
}
