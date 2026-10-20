"use server";

/**
 * « Mon CV » adapté à une offre — actions serveur : lire l'Adaptation, lancer le jury, la Demande
 * en plus, enregistrer les décisions, l'en-tête, composer le PDF adapté, le retirer.
 *
 * Toujours sous la session du compte (RLS et droits de la 175). Vercel n'appelle aucun modèle :
 * le jury passe par la file (`cv_jury`). Le PDF se compose ici, sans modèle. Sans compte
 * (démonstration, accès local sans connexion) : un jury fictif, rien n'est écrit.
 * Rien du CV ni de l'en-tête dans un journal.
 */
import { headers } from "next/headers";
import type { SupabaseClient } from "@supabase/supabase-js";
import { devAuthEnabled } from "../dev-auth";
import { logEvent } from "../log";
import { supabaseConfigured } from "../supabase";
import { createServerSupabase } from "../supabase-server";
import { adaptedVersion, digestOf, effectiveCorrections, parseAdaptation, type Adaptation, type Header } from "./adapt";
import { deleteAdaptation, headerFromProfile, pdfLink, readAdaptation, readAdaptationById, readAdaptedOffers, readBaseNow, readOffer, requestJury, requestMore, saveChoices, saveHeader, storePdf } from "./adapt-db";
import { demoAdaptation } from "./adapt-demo";
import { isUuid } from "./db";
import { composePdf, TooLong } from "./pdf";

export type AdaptMode = "db" | "demo" | "closed";
export type AdaptLoad =
  | { ok: true; mode: AdaptMode; offer: { title: string; company: string } | null; adaptation: Adaptation | null; baseCount: number; baseChanged: boolean; headerDefault: Header }
  | { ok: false; error: string };
export type Done = { ok: true } | { ok: false; error: string };

async function account(): Promise<{ sb: SupabaseClient; userId: string } | null> {
  if (!supabaseConfigured || devAuthEnabled((await headers()).get("host"))) return null;
  const sb = await createServerSupabase();
  const { data } = await sb.auth.getClaims();
  const userId = (data?.claims as { sub?: string } | undefined)?.sub;
  return userId ? { sb, userId } : null;
}

const failed = (err: unknown, fallback: string): { ok: false; error: string } => {
  // Le message d'une erreur de la base peut citer une valeur : seul son type va au journal.
  logEvent("warn", "cv.adapt.failed", { error: err instanceof Error ? err.name : typeof err });
  return { ok: false, error: err instanceof Error && /^[A-ZÀ-Ü1-9]/.test(err.message) && err.message.length < 160 ? err.message : fallback };
};

/** Le jury a-t-il lu une autre version du CV de base que celle d'aujourd'hui ? */
function changedSince(adaptation: Adaptation | null, now: { id: string; text: string }[]): boolean {
  if (!adaptation || adaptation.base.length === 0) return false;
  const key = (lines: { id: string; text: string }[]) => lines.map((l) => `${l.id}\u0000${l.text}`).join("\u0001");
  return key(adaptation.base) !== key(now);
}

export async function loadAdaptation(opportunityId: string): Promise<AdaptLoad> {
  try {
    const me = await account();
    if (!me) {
      const offer = { title: "Technology Developer Intern", company: "Nordlys Bank" };
      return { ok: true, mode: "demo", offer, adaptation: demoAdaptation(String(opportunityId)), baseCount: 10, baseChanged: false, headerDefault: { name: "Camille Martin", contacts: [] } };
    }
    const [read, now, header, offer] = await Promise.all([
      readAdaptation(me.sb, String(opportunityId)),
      readBaseNow(me.sb),
      headerFromProfile(me.sb, me.userId).catch(() => ({ name: "", contacts: [] })),
      readOffer(me.sb, String(opportunityId)),
    ]);
    if (!read.available) return { ok: true, mode: "closed", offer, adaptation: null, baseCount: now.length, baseChanged: false, headerDefault: header };
    return { ok: true, mode: "db", offer, adaptation: read.adaptation, baseCount: now.length, baseChanged: changedSince(read.adaptation, now), headerDefault: header };
  } catch (err) {
    return failed(err, "L'adaptation n'a pas pu être lue. Recharge la page.");
  }
}

export async function startJuryAction(opportunityId: string): Promise<AdaptLoad> {
  try {
    const me = await account();
    if (!me) return { ok: false, error: "La démonstration ne lance pas de jury." };
    await requestJury(me.sb, String(opportunityId));
    logEvent("info", "cv.jury.requested", {});
    return loadAdaptation(opportunityId);
  } catch (err) {
    return failed(err, "Le jury n'a pas pu être lancé. Réessaie.");
  }
}

export async function requestMoreAction(adaptationId: string, text: string): Promise<Done> {
  try {
    const me = await account();
    if (!me) return { ok: false, error: "La démonstration n'envoie rien à l'IA." };
    await requestMore(me.sb, String(adaptationId), String(text ?? ""));
    logEvent("info", "cv.jury.more", {});
    return { ok: true };
  } catch (err) {
    return failed(err, "La demande n'est pas partie. Réessaie.");
  }
}

async function write(op: (me: { sb: SupabaseClient; userId: string }) => Promise<void>, fallback: string): Promise<Done> {
  try {
    const me = await account();
    if (!me) return { ok: true }; // démonstration : l'écran garde le geste en mémoire
    await op(me);
    return { ok: true };
  } catch (err) {
    return failed(err, fallback);
  }
}

export async function saveChoicesAction(adaptationId: string, decisions: unknown, manual: unknown): Promise<Done> {
  return write((me) => saveChoices(me.sb, String(adaptationId), decisions, manual), "Ta décision n'a pas été enregistrée. Réessaie.");
}

export async function saveHeaderAction(adaptationId: string, header: unknown): Promise<Done> {
  return write(async (me) => void (await saveHeader(me.sb, String(adaptationId), header)), "L'en-tête n'a pas été enregistré. Réessaie.");
}

function parsedDemo(demo: { decisions: unknown; manual: unknown; header: unknown } | undefined): Partial<Adaptation> {
  if (!demo) return {};
  const parsed = parseAdaptation({ decisions: demo.decisions, manual: demo.manual, header: demo.header });
  return { decisions: parsed.decisions, manual: parsed.manual, header: parsed.header };
}

export type PdfResult = { ok: true; url: string; digest: string } | { ok: false; error: string; overflow?: number };

/**
 * Compose le PDF de la Version adaptée telle que la base la tient (jamais celle de l'écran), le
 * range, et rend un lien court. `demo` : en démonstration seulement, les gestes gardés à l'écran.
 */
export async function composePdfAction(adaptationId: string, opportunityId: string, demo?: { decisions: unknown; manual: unknown; header: unknown }): Promise<PdfResult> {
  try {
    const me = await account();
    const a = me ? await readAdaptationById(me.sb, String(adaptationId)) : { ...demoAdaptation(String(opportunityId)), ...parsedDemo(demo) };
    if (a.header.name.trim() === "") return { ok: false, error: "Écris ton nom dans l'en-tête du PDF." };
    const version = adaptedVersion(a.base, effectiveCorrections(a));
    const pdf = await composePdf(version, a.header);
    const digest = digestOf(version, a.header);
    if (!me) return { ok: true, url: `data:application/pdf;base64,${Buffer.from(pdf).toString("base64")}`, digest };
    await storePdf(me.sb, me.userId, a.id, pdf, digest);
    logEvent("info", "cv.adapted.pdf", { bytes: pdf.length });
    return { ok: true, url: await pdfLink(me.sb, me.userId, a.id, 300), digest };
  } catch (err) {
    if (err instanceof TooLong) return { ok: false, error: err.message, overflow: err.overflowLines };
    return failed(err, "Le PDF n'a pas pu être composé. Réessaie.");
  }
}

export async function pdfLinkAction(adaptationId: string): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  try {
    const me = await account();
    if (!me) return { ok: false, error: "La démonstration ne garde pas de PDF." };
    if (!isUuid(adaptationId)) return { ok: false, error: "Adaptation inconnue." };
    return { ok: true, url: await pdfLink(me.sb, me.userId, adaptationId, 300) };
  } catch (err) {
    return failed(err, "Le PDF n'a pas pu être ouvert.");
  }
}

export async function deleteAdaptationAction(adaptationId: string): Promise<Done> {
  return write((me) => deleteAdaptation(me.sb, me.userId, String(adaptationId)), "L'adaptation n'a pas été supprimée. Réessaie.");
}

/** Les offres qui ont un PDF adapté (listes : « CV adapté »). */
export async function adaptedOffersAction(): Promise<string[]> {
  try {
    const me = await account();
    return me ? await readAdaptedOffers(me.sb) : [];
  } catch {
    return [];
  }
}
