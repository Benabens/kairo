/**
 * Adresse de suivi (migration 156) : la réception d'un message par Resend — module pur côté
 * serveur. Le webhook ne garde RIEN du message : il vérifie la signature Svix, lit de quoi
 * trouver le compte (destinataires) et l'identifiant Resend, et passe la main à la base
 * (`mail_inbound_accept`, jeton partagé, jamais la clé service-role). Le worker relira le
 * message chez Resend pour le lire.
 *
 * Ouverte seulement quand tout est posé (Vercel) : KAIRO_MAIL_FORWARD=1, le secret du webhook
 * (RESEND_INBOUND_WEBHOOK_SECRET, « whsec_… »), le jeton partagé avec la base
 * (MAIL_INBOUND_RPC_SECRET) et le sous-domaine de réception (KAIRO_MAIL_FORWARD_DOMAIN).
 */
import { createHmac, timingSafeEqual } from "node:crypto";

type Env = Record<string, string | undefined>;

export function mailForwardEnabled(env: Env = process.env): boolean {
  return (
    env.KAIRO_MAIL_FORWARD === "1" &&
    !!env.RESEND_INBOUND_WEBHOOK_SECRET?.startsWith("whsec_") &&
    !!env.MAIL_INBOUND_RPC_SECRET &&
    !!env.KAIRO_MAIL_FORWARD_DOMAIN
  );
}

export function mailForwardDomain(env: Env = process.env): string | null {
  const d = (env.KAIRO_MAIL_FORWARD_DOMAIN ?? "").trim().toLowerCase();
  return /^[a-z0-9.-]+\.[a-z]{2,}$/.test(d) ? d : null;
}

/** Fenêtre de rejeu d'une signature (Svix : 5 minutes). */
const TOLERANCE_S = 300;

/**
 * La signature d'un webhook Resend (Svix) : HMAC-SHA256 de « id.horodatage.corps brut » avec le
 * secret (partie base64 après « whsec_ »), comparée à temps constant à chacune des signatures
 * « v1,… » de l'en-tête ; horodatage à 5 minutes au plus de maintenant.
 */
export function verifySvix(input: {
  body: string;
  id: string | null;
  timestamp: string | null;
  signature: string | null;
  secret: string;
  nowSec: number;
}): boolean {
  const { body, id, timestamp, signature, secret, nowSec } = input;
  if (!id || !timestamp || !signature || !secret.startsWith("whsec_")) return false;
  const ts = Number(timestamp);
  if (!Number.isInteger(ts) || Math.abs(nowSec - ts) > TOLERANCE_S) return false;
  const key = Buffer.from(secret.slice("whsec_".length), "base64");
  if (key.length === 0) return false;
  const expected = createHmac("sha256", key).update(`${id}.${timestamp}.${body}`).digest();
  return signature.split(" ").some((part) => {
    const [version, value] = part.split(",", 2);
    if (version !== "v1" || !value) return false;
    const given = Buffer.from(value, "base64");
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}

export interface InboundEvent {
  resendId: string;
  to: string[];
  receivedAt: string | null;
  from: string | null;
  subject: string | null;
}

/** L'événement `email.received` de Resend ; null pour tout autre (ignoré). */
export function parseInboundEvent(raw: unknown): InboundEvent | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as { type?: unknown; data?: unknown };
  if (r.type !== "email.received" || !r.data || typeof r.data !== "object") return null;
  const d = r.data as Record<string, unknown>;
  const id = typeof d.email_id === "string" ? d.email_id : typeof d.id === "string" ? d.id : null;
  if (!id || !/^[A-Za-z0-9-]{4,64}$/.test(id)) return null;
  const to = Array.isArray(d.to) ? d.to.filter((t): t is string => typeof t === "string").slice(0, 20) : [];
  const text = (v: unknown, max: number) => (typeof v === "string" && v ? v.slice(0, max) : null);
  return {
    resendId: id,
    to,
    receivedAt: text(d.created_at, 40),
    from: text(d.from, 320),
    subject: text(d.subject, 300),
  };
}
