/**
 * « Connecter Gmail » côté serveur (migration 177, docs/MAIL-CONNECT.md). Serveur seulement.
 *
 * - Client OAuth WEB d'un projet Google À PART de la connexion à Kairo (`GOOGLE_MAIL_CLIENT_ID`,
 *   `GOOGLE_MAIL_CLIENT_SECRET`) : les scopes restreints de Gmail ne touchent jamais l'écran de
 *   connexion public.
 * - L'autorisation en cours (état + vérificateur PKCE S256) vit dans un cookie httpOnly SCELLÉ
 *   (clé `KAIRO_MAIL_TOKEN_KEY`, `user_id` en donnée associée), dix minutes : un autre compte, ou
 *   un état qui ne correspond pas, et l'autorisation est refusée.
 * - Le jeton de rafraîchissement est scellé de même avant d'aller en base (`mail_gmail_save`) ;
 *   jamais en clair en base, jamais dans un journal ni dans une réponse au navigateur.
 */
// Serveur seulement, comme sealed.ts : `node:crypto` n'existe pas dans un bundle navigateur (le build
// casse si un composant client l'importe). Pas de `server-only` : les tests le lisent sous tsx.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { GMAIL_STATE_TTL_S } from "./mail-gmail";
import { SealError, loadKey, seal, unseal } from "./sealed";
import { siteUrl } from "./site-url";

export const TOKEN_KEY_ENV = "KAIRO_MAIL_TOKEN_KEY";
// L'usage, scellé avec la valeur : l'état d'une autorisation et un jeton partagent la clé et le
// compte, jamais l'un ne se lit comme l'autre (scraper/mail/connect.py › TOKEN_USE).
const STATE_USE = "gmail_oauth";
const TOKEN_USE = "gmail_token";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const REVOKE_URL = "https://oauth2.googleapis.com/revoke";
const PROFILE_URL = "https://gmail.googleapis.com/gmail/v1/users/me/profile";

type Env = Record<string, string | undefined>;

export interface GmailConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  key: Buffer;
}

/** Client Google et clé de scellement posés ? Sinon la connexion n'est pas ouverte (null). */
export function gmailConfig(env: Env = process.env): GmailConfig | null {
  const clientId = env.GOOGLE_MAIL_CLIENT_ID?.trim();
  const clientSecret = env.GOOGLE_MAIL_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) return null;
  let key: Buffer;
  try {
    key = loadKey(env[TOKEN_KEY_ENV], TOKEN_KEY_ENV);
  } catch {
    return null;
  }
  return { clientId, clientSecret, redirectUri: `${siteUrl()}/api/mail/google/callback`, key };
}

const b64url = (buf: Buffer) => buf.toString("base64url");

/** Une autorisation qui commence : l'état, le défi PKCE, et le cookie scellé qui les retient. */
export function newAttempt(userId: string, key: Buffer, nowMs = Date.now()): { state: string; challenge: string; cookie: string } {
  const state = b64url(randomBytes(24));
  const verifier = b64url(randomBytes(48));
  const challenge = b64url(createHash("sha256").update(verifier).digest());
  const cookie = seal({ use: STATE_USE, state, verifier, exp: Math.floor(nowMs / 1000) + GMAIL_STATE_TTL_S }, userId, key);
  return { state, challenge, cookie };
}

/** Le vérificateur PKCE si le cookie est celui de CE compte, pour CET état, pas expiré ; sinon null. */
export function readAttempt(cookie: string | undefined, userId: string, key: Buffer, state: string, nowMs = Date.now()): string | null {
  if (!cookie || !state) return null;
  try {
    const value = unseal(cookie, userId, key);
    if (value.use !== STATE_USE) return null;
    const kept = typeof value.state === "string" ? Buffer.from(value.state) : Buffer.alloc(0);
    const given = Buffer.from(state);
    if (kept.length !== given.length || !timingSafeEqual(kept, given)) return null;
    if (typeof value.exp !== "number" || value.exp * 1000 < nowMs) return null;
    return typeof value.verifier === "string" ? value.verifier : null;
  } catch (err) {
    if (err instanceof SealError) return null;
    throw err;
  }
}

export interface GoogleTokens {
  refreshToken: string;
  accessToken: string;
  scope: string;
}

/** Échange le code contre les jetons. Null si Google refuse (code périmé, déjà utilisé…). */
export async function exchangeCode(cfg: GmailConfig, code: string, verifier: string, fetchImpl: typeof fetch = fetch): Promise<GoogleTokens | null> {
  const res = await fetchImpl(TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      code,
      code_verifier: verifier,
      grant_type: "authorization_code",
      redirect_uri: cfg.redirectUri,
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) return null;
  const data = (await res.json()) as Record<string, unknown>;
  const refreshToken = typeof data.refresh_token === "string" ? data.refresh_token : "";
  const accessToken = typeof data.access_token === "string" ? data.access_token : "";
  if (!refreshToken || !accessToken) {
    // Un accès sans jeton de rafraîchissement ne sert à rien : retiré tout de suite chez Google.
    if (accessToken) await revokeToken(accessToken, fetchImpl);
    return null;
  }
  return { refreshToken, accessToken, scope: typeof data.scope === "string" ? data.scope : "" };
}

/** L'adresse de la boîte autorisée (pour que la personne sache laquelle est lue). */
export async function gmailAddress(accessToken: string, fetchImpl: typeof fetch = fetch): Promise<string | null> {
  const res = await fetchImpl(PROFILE_URL, { headers: { authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(15_000) });
  if (!res.ok) return null;
  const data = (await res.json()) as { emailAddress?: unknown };
  return typeof data.emailAddress === "string" ? data.emailAddress : null;
}

/** Révoque un jeton chez Google (déconnexion, ou autorisation abandonnée). Au mieux : jamais bloquant. */
export async function revokeToken(token: string, fetchImpl: typeof fetch = fetch): Promise<boolean> {
  try {
    const res = await fetchImpl(REVOKE_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token }),
      signal: AbortSignal.timeout(10_000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/** Le jeton de rafraîchissement scellé pour la base (format de sealed.ts, lu par le worker). */
export function sealToken(tokens: GoogleTokens, userId: string, key: Buffer): string {
  return seal({ use: TOKEN_USE, refresh_token: tokens.refreshToken, scope: tokens.scope }, userId, key);
}

/** Le jeton descellé (tests ; la révocation d'une boîte déconnectée est faite par le worker) ; null s'il est illisible. */
export function unsealToken(sealed: string, userId: string, key: Buffer): string | null {
  try {
    const value = unseal(sealed, userId, key);
    return value.use === TOKEN_USE && typeof value.refresh_token === "string" ? value.refresh_token : null;
  } catch {
    return null;
  }
}
