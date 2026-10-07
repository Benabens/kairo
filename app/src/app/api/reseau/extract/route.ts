/**
 * Capture — note en vrac → brouillon de validation (rien n'est écrit ici).
 *
 * Exception documentée (docs/LLM-ROUTING.md) : cette route appelle Gemini EN
 * DIRECT, parce que la Capture exige une réponse immédiate. Un appel coûte : la
 * lecture par l'IA est réservée au PROPRIÉTAIRE (reconnu par la base) tant que
 * quota et limite de débit n'existent pas pour les autres comptes
 * (docs/TENANCY.md § 6) ; un autre compte reçoit l'extraction minimale, gratuite.
 * Ordre : notification LinkedIn courte → lecture déterministe (instantanée) ;
 * sinon LLM ; LLM absent, en panne ou non ouvert → extraction minimale, dite
 * comme telle.
 */
import { NextResponse, type NextRequest } from "next/server";
import { isOwner } from "@/lib/owner";
import { devAuthEnabled } from "@/lib/dev-auth";
import {
  buildSystemPrompt,
  draftFromExtraction,
  fallbackExtraction,
  jsonFromText,
  parseExtraction,
  type Extraction,
} from "@/lib/reseau/capture";
import { extractionFromNotice, parseJobChangeNotice } from "@/lib/reseau/job-change";
import { captureCompletion, captureLlmConfigured } from "@/lib/reseau/llm";
import { mockNetworkSnapshot } from "@/lib/reseau/mock";
import { rateLimit, tooManyRequests } from "@/lib/rate-limit";
import { orgKindOf, PERSON_SELECT, reseauClient, reseauSchema, toContact, type PersonRow } from "@/lib/reseau/server";
import type { Contact, Organization } from "@/lib/reseau/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Gemini répond en 4-20 s ; budget total 50 s, modèle de repli compris (jamais au-delà de la limite Vercel).
export const maxDuration = 60;

const MAX_NOTE = 6000;
const NOTICE_MAX = 320;

const PARIS_DAY = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" });
const PARIS_LONG = new Intl.DateTimeFormat("fr-FR", { dateStyle: "full", timeZone: "Europe/Paris" });

type Source = "llm" | "notice" | "fallback";

export async function POST(request: NextRequest) {
  // Cette route peut engager un coût. Le middleware est une première ligne de
  // défense, pas une autorisation : en preview mal configurée (ou sans
  // Supabase), il peut laisser passer la requête. Authentifier ici AVANT de
  // lire la note, de charger les fixtures ou d'envisager un appel Gemini.
  const devBypass = devAuthEnabled(request.headers.get("host"));
  const sb = await reseauClient();
  // Sans Supabase (démo) ou en bypass dev : comme avant. Sinon l'IA suit le compte.
  let llmOpen = true;
  if (!devBypass) {
    if (!sb) return NextResponse.json({ error: "Non authentifié." }, { status: 401 });
    const { data, error } = await sb.auth.getClaims().catch(() => ({ data: null, error: new Error("auth failure") }));
    const email = (data?.claims as { email?: unknown } | undefined)?.email;
    if (error || typeof email !== "string") {
      return NextResponse.json({ error: "Non authentifié." }, { status: 401 });
    }
    llmOpen = await isOwner(sb);
    // Cadence bornée par compte (migration 071) : la route lit le réseau du compte et,
    // pour le propriétaire, peut coûter un appel Gemini.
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

  // Contacts et organisations de Ben : le LLM reconnaît un contact existant au lieu de le dupliquer.
  let contacts: Contact[] = [];
  let organizations: Organization[] = [];
  if (sb) {
    const [persons, orgs] = await Promise.all([
      reseauSchema(sb).from("person").select(PERSON_SELECT).order("last_contact_at", { ascending: false, nullsFirst: false }),
      reseauSchema(sb).from("organization").select("id, name, kind"),
    ]);
    if (persons.error || orgs.error) {
      console.warn("[capture] contacts indisponibles :", persons.error?.message ?? orgs.error?.message);
    } else {
      contacts = (persons.data as unknown as PersonRow[]).map((p) => toContact(p));
      organizations = (orgs.data as { id: string; name: string; kind: string }[]).map((o) => ({ ...o, kind: orgKindOf(o.kind) }));
    }
  } else {
    const demo = mockNetworkSnapshot();
    contacts = demo.contacts;
    organizations = demo.organizations;
  }

  const todayIso = PARIS_DAY.format(new Date());
  let extraction: Extraction;
  let source: Source;
  let warning: string | null = null;
  const notice = note.length <= NOTICE_MAX ? parseJobChangeNotice(note) : null;
  if (notice) {
    extraction = extractionFromNotice(notice, contacts);
    source = "notice";
  } else if (!llmOpen) {
    extraction = fallbackExtraction(note);
    source = "fallback";
    warning = "La lecture par l'IA n'est pas encore ouverte sur ton compte : fiche minimale, complète-la à la main.";
  } else if (captureLlmConfigured()) {
    try {
      const started = Date.now();
      const { text, model } = await captureCompletion(buildSystemPrompt(contacts, PARIS_LONG.format(new Date()), todayIso), note);
      const json = jsonFromText(text);
      if (json === null) throw new Error("réponse sans JSON");
      extraction = parseExtraction(json, note);
      source = "llm";
      console.info(`[capture] extraction ${model} en ${Date.now() - started} ms`);
    } catch (err) {
      console.error("[capture] extraction LLM échouée :", err instanceof Error ? err.message : err);
      extraction = fallbackExtraction(note);
      source = "fallback";
      warning = "L'IA n'a pas répondu : extraction minimale, complète la fiche à la main.";
    }
  } else {
    extraction = fallbackExtraction(note);
    source = "fallback";
    warning = "IA de capture non configurée (LLM_BASE_URL / LLM_API_KEY) : extraction minimale.";
  }

  const draft = draftFromExtraction(extraction, note, contacts, organizations, todayIso);
  return NextResponse.json({ draft, source, warning });
}
