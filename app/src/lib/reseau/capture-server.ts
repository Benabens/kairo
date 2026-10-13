/**
 * Capture — ce que ses routes serveur partagent : la session, le réseau du compte et la
 * file (`llm_job`, kind `capture_extract`, migration 115).
 */
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { devAuthEnabled } from "@/lib/dev-auth";
import { logEvent } from "@/lib/log";
import type { PromptContext } from "./capture";
import type { CaptureJobRow, CaptureNetwork } from "./capture-read";
import { mockNetworkSnapshot } from "./mock";
import { orgKindOf, PERSON_SELECT, reseauClient, reseauSchema, toContact, type PersonRow } from "./server";

export interface CaptureSession {
  /** null : démo sans Supabase, admise seulement en bypass de développement. */
  sb: SupabaseClient | null;
  devBypass: boolean;
}

/**
 * Ces routes peuvent engager un coût. Le middleware est une première ligne de défense,
 * pas une autorisation : en preview mal configurée (ou sans Supabase), il peut laisser
 * passer la requête. On authentifie ici AVANT de lire la note, de charger les fixtures
 * ou d'envisager un appel à une IA.
 */
export async function captureSession(request: NextRequest): Promise<CaptureSession | NextResponse> {
  const devBypass = devAuthEnabled(request.headers.get("host"));
  const sb = await reseauClient();
  if (devBypass) return { sb, devBypass };
  const refused = NextResponse.json({ error: "Non authentifié." }, { status: 401 });
  if (!sb) return refused;
  const { data, error } = await sb.auth.getClaims().catch(() => ({ data: null, error: new Error("auth failure") }));
  const email = (data?.claims as { email?: unknown } | undefined)?.email;
  return error || typeof email !== "string" ? refused : { sb, devBypass };
}

/** Contacts et organisations du compte : le lecteur reconnaît un contact existant au lieu de le dupliquer. */
export async function loadCaptureNetwork(sb: SupabaseClient | null): Promise<CaptureNetwork> {
  if (!sb) {
    const demo = mockNetworkSnapshot();
    return { contacts: demo.contacts, organizations: demo.organizations };
  }
  const [persons, orgs] = await Promise.all([
    reseauSchema(sb).from("person").select(PERSON_SELECT).order("last_contact_at", { ascending: false, nullsFirst: false }),
    reseauSchema(sb).from("organization").select("id, name, kind"),
  ]);
  if (persons.error || orgs.error) {
    logEvent("warn", "capture.network.unavailable", { why: persons.error?.message ?? orgs.error?.message });
    return { contacts: [], organizations: [] };
  }
  return {
    contacts: (persons.data as unknown as PersonRow[]).map((p) => toContact(p)),
    organizations: (orgs.data as { id: string; name: string; kind: string }[]).map((o) => ({ ...o, kind: orgKindOf(o.kind) })),
  };
}

/** La note part en file pour le worker du compte ; rend l'identifiant du job. */
export async function enqueueCaptureJob(sb: SupabaseClient, note: string, context: PromptContext): Promise<string> {
  const { data, error } = await sb.rpc("capture_job_enqueue", { p_note: note, p_context: context });
  if (error || typeof data !== "string") throw new Error(error?.message ?? "file indisponible");
  return data;
}

/** Le job du compte (RLS : jamais celui d'un autre), ou null. */
export async function readCaptureJob(sb: SupabaseClient, id: string): Promise<CaptureJobRow | null> {
  const { data, error } = await sb.from("llm_job").select("status, payload, result").eq("id", id).eq("kind", "capture_extract").maybeSingle();
  if (error) throw new Error(error.message);
  return (data as CaptureJobRow | null) ?? null;
}

/** L'écran n'attend plus ce job : annulé s'il était en file, note et lecture effacées de sa ligne. */
export async function closeCaptureJob(sb: SupabaseClient, id: string): Promise<void> {
  const { error } = await sb.rpc("capture_job_close", { p_id: id });
  if (error) throw new Error(error.message);
}
