/**
 * Connexion par mot de passe des comptes de RELECTURE des annuaires (ChatGPT, Claude) — page
 * `/login/relecture`, migration 226, mcp/docs/annuaire-chatgpt.md. OpenAI exige des identifiants de
 * relecteur sans code e-mail ni lien magique ; Kairo n'a pas de mot de passe pour les autres comptes.
 *
 * Un compte de relecture porte `app_metadata.kairo_review_until` (date de fin), posé par l'API Auth
 * Admin (`scripts/review-account/setup.sh`) : le compte ne peut pas le modifier, et Supabase le rend
 * avec la session. Tout autre compte — même s'il avait un mot de passe — est refusé et sa session
 * fermée aussitôt, avec le même message qu'un mauvais mot de passe.
 */
import { createHash } from "node:crypto";

/** Message unique de refus : ne dit jamais si l'adresse existe, a un mot de passe, ou est un compte de relecture. */
export const REVIEW_LOGIN_REFUSED = "Adresse ou mot de passe incorrect.";
export const REVIEW_LOGIN_RATE = "Trop de tentatives. Attends un quart d'heure avant de réessayer.";
export const REVIEW_LOGIN_UNAVAILABLE = "La connexion de relecture n'est pas disponible pour l'instant.";

/** Mot de passe plausible (borne haute : on n'envoie pas un mégaoctet à Supabase). */
export const REVIEW_PASSWORD_MAX = 200;

interface UserLike {
  app_metadata?: Record<string, unknown> | null;
}

/** Vrai si le compte porte un drapeau de relecture encore valide à `now`. */
export function isReviewAccount(user: UserLike | null | undefined, now: Date): boolean {
  const raw = user?.app_metadata?.kairo_review_until;
  if (typeof raw !== "string" || !raw) return false;
  const until = Date.parse(raw);
  return Number.isFinite(until) && until > now.getTime();
}

/** Adresse IP du client derrière Vercel (premier maillon de `x-forwarded-for`), sinon `x-real-ip`. */
export function clientIp(headers: { get(name: string): string | null }): string {
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || headers.get("x-real-ip")?.trim() || "inconnue";
}

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

/** Clés du garde-fou de débit (`review_login_throttle`) : empreintes seulement, jamais l'IP ni l'adresse en clair. */
export function reviewThrottleKeys(ip: string, email: string): [string, string] {
  return [sha256(`ip:${ip}`), sha256(`email:${email.trim().toLowerCase()}`)];
}
