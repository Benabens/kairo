/**
 * POST /api/mail/inbound — un message reçu à une adresse de suivi (migration 156).
 *
 * Resend reçoit le message et poste l'événement `email.received` (métadonnées seulement) signé
 * par Svix. La route vérifie la signature sur le corps brut, puis annonce le message à la base
 * par `mail_inbound_accept` — clé anon + jeton partagé MAIL_INBOUND_RPC_SECRET, jamais la clé
 * service-role sur Vercel. La base n'en garde que l'identifiant Resend (le worker relira le
 * message chez Resend) ; ni l'expéditeur ni l'objet ne sont gardés, ni écrits au journal.
 *
 * Fermée (503) tant que KAIRO_MAIL_FORWARD, les deux secrets et le domaine ne sont pas posés.
 */
import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { logEvent } from "@/lib/log";
import { mailForwardEnabled, parseInboundEvent, verifySvix } from "@/lib/mail-inbound";

export const runtime = "nodejs";

function anonClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) throw new Error("Supabase non configuré.");
  return createClient(url, key, { auth: { persistSession: false } });
}

export async function POST(request: Request): Promise<NextResponse> {
  if (!mailForwardEnabled()) return NextResponse.json({ error: "réception fermée" }, { status: 503 });
  const raw = await request.text();
  if (raw.length > 256_000) return NextResponse.json({ error: "trop grand" }, { status: 413 });
  const signed = verifySvix({
    body: raw,
    id: request.headers.get("svix-id"),
    timestamp: request.headers.get("svix-timestamp"),
    signature: request.headers.get("svix-signature"),
    secret: process.env.RESEND_INBOUND_WEBHOOK_SECRET ?? "",
    nowSec: Math.floor(Date.now() / 1000),
  });
  if (!signed) return NextResponse.json({ error: "signature invalide" }, { status: 400 });

  let event;
  try {
    event = parseInboundEvent(JSON.parse(raw));
  } catch {
    return NextResponse.json({ error: "corps illisible" }, { status: 400 });
  }
  if (!event) return NextResponse.json({ received: true, ignored: true });

  const { data, error } = await anonClient().rpc("mail_inbound_accept", {
    p_secret: process.env.MAIL_INBOUND_RPC_SECRET ?? "",
    p_to: event.to,
    p_resend_id: event.resendId,
    p_received_at: event.receivedAt,
    p_from: event.from,
    p_subject: event.subject,
  });
  if (error) {
    // Resend renvoie l'événement plus tard : rien n'est perdu. Ni adresse ni objet au journal.
    logEvent("error", "mail.inbound", { status: "error", code: error.code ?? null });
    return NextResponse.json({ error: "réception impossible" }, { status: 500 });
  }
  logEvent("info", "mail.inbound", { status: typeof data === "string" ? data : "unknown" });
  return NextResponse.json({ received: true });
}
