/**
 * Lien « Ne plus recevoir » du résumé du jour (e-mails v2, docs/EMAIL.md § Désinscription).
 * Jeton `v1.<compte>.<AAAAMMJJ>.<signature>` : HMAC-SHA256 de `alert-unsubscribe:v1:<compte>:<jour>`
 * par KAIRO_UNSUB_SECRET (Vercel + Railway), en base64url, 32 caractères. Le scraper le signe
 * (`scraper/notify/unsubscribe.py`, même vecteur de test), l'app le vérifie. Il ne sert qu'à
 * ÉTEINDRE l'e-mail d'un compte : une fuite ne coûte qu'un e-mail en moins, d'où une validité longue.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

export const UNSUB_MAX_AGE_DAYS = 365;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function unsubscribeSecret(): string {
  return process.env.KAIRO_UNSUB_SECRET?.trim() ?? "";
}

const sign = (secret: string, user: string, day: string) =>
  createHmac("sha256", secret).update(`alert-unsubscribe:v1:${user}:${day}`).digest("base64url").slice(0, 32);

const dayOf = (d: Date) => d.toISOString().slice(0, 10).replaceAll("-", "");

export function unsubscribeToken(secret: string, userId: string, issued: Date): string {
  const day = dayOf(issued);
  return `v1.${userId}.${day}.${sign(secret, userId, day)}`;
}

export type UnsubscribeCheck = { ok: true; userId: string } | { ok: false; reason: "invalide" | "expiré" };

export function verifyUnsubscribeToken(secret: string, token: string, now: Date = new Date()): UnsubscribeCheck {
  const [v, user, day, sig] = token.split(".");
  if (!secret || v !== "v1" || !user || !UUID.test(user) || !day || !/^\d{8}$/.test(day) || !sig) return { ok: false, reason: "invalide" };
  const want = Buffer.from(sign(secret, user, day));
  const got = Buffer.from(sig);
  if (got.length !== want.length || !timingSafeEqual(got, want)) return { ok: false, reason: "invalide" };
  const issued = Date.UTC(Number(day.slice(0, 4)), Number(day.slice(4, 6)) - 1, Number(day.slice(6, 8)));
  if (now.getTime() - issued > UNSUB_MAX_AGE_DAYS * 86_400_000) return { ok: false, reason: "expiré" };
  return { ok: true, userId: user };
}
