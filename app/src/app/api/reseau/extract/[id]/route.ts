/**
 * Capture — l'écran suit la note qu'il a mise en file (job `capture_extract`, migration 115).
 *
 * GET    : où en est le job — en attente, lu (la fiche, passée par les mêmes garde-fous
 *          que Gemini), ou échoué avec une raison que la personne comprend.
 * DELETE : l'écran n'attend plus (réponse reçue, délai passé, écran quitté) : le job
 *          est annulé s'il était en file, et la note comme sa lecture sont effacées de
 *          sa ligne — une note de Capture parle de tiers, elle ne reste pas en file.
 *
 * Aucune IA n'est appelée ici ; la RLS ne montre à un compte que ses jobs.
 */
import { NextResponse, type NextRequest } from "next/server";
import { logEvent } from "@/lib/log";
import { captureJobView } from "@/lib/reseau/capture-read";
import { captureSession, closeCaptureJob, loadCaptureNetwork, readCaptureJob } from "@/lib/reseau/capture-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Context = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, { params }: Context) {
  const session = await captureSession(request);
  if (session instanceof NextResponse) return session;
  const { id } = await params;
  if (!session.sb || !UUID.test(id)) return NextResponse.json({ error: "Lecture introuvable." }, { status: 404 });
  try {
    const job = await readCaptureJob(session.sb, id);
    // Le réseau du compte ne sert qu'à bâtir la fiche : seulement quand la lecture est là,
    // jamais pour un job en attente, échoué ou déjà vidé (un écran qui redemanderait en boucle).
    const readable = job?.status === "done" && Boolean(job.payload?.note) && Boolean(job.result?.extraction);
    const network = readable ? await loadCaptureNetwork(session.sb) : { contacts: [], organizations: [] };
    return NextResponse.json(captureJobView(job, network));
  } catch (err) {
    logEvent("error", "capture.job.unreadable", { why: err instanceof Error ? err.message : "inconnu" });
    return NextResponse.json({ error: "Lecture indisponible." }, { status: 503 });
  }
}

export async function DELETE(request: NextRequest, { params }: Context) {
  const session = await captureSession(request);
  if (session instanceof NextResponse) return session;
  const { id } = await params;
  if (!session.sb || !UUID.test(id)) return new NextResponse(null, { status: 204 });
  try {
    await closeCaptureJob(session.sb, id);
  } catch (err) {
    // Rien à dire à la personne : le ménage du worker (`capture_job_purge`) repassera.
    logEvent("warn", "capture.job.not_closed", { why: err instanceof Error ? err.message : "inconnu" });
  }
  return new NextResponse(null, { status: 204 });
}
