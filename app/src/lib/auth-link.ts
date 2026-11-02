/**
 * Lien de connexion reçu par e-mail (`/auth/confirm`) et code de repli : règles PURES
 * (docs/lien-scanner/RAPPORT.md).
 *
 * Un lien d'e-mail n'est JAMAIS consommé par un GET. L'antivirus d'une messagerie (Microsoft Safe
 * Links, Proofpoint…) ouvre chaque lien avant la personne ; le jeton étant à usage unique, il ne lui
 * restait plus rien (29/10 : deux liens d'un compte @epfl.ch consommés par notre propre GET, 55 s et
 * 15 s après l'envoi). `/auth/confirm` n'affiche qu'un bouton ; seul le POST de ce bouton
 * (`/auth/verify`, même origine) appelle `verifyOtp`. Le code à 6 chiffres du même e-mail est la
 * même clé sous une autre forme : il sert quand la messagerie a cassé le lien ou qu'on l'ouvre
 * ailleurs.
 */
import type { AuthFailure } from "./login-errors";
import { consentReturnPath } from "./oauth-consent";

/** Les types que portent les gabarits Supabase (`supabase/templates/`) : lien magique, inscription, invitation. */
export const LINK_TYPES = ["email", "magiclink", "signup", "invite"] as const;
export type LinkType = (typeof LINK_TYPES)[number];

/** `token_hash` (hexadécimal, ou `pkce_…`) et code PKCE : jamais autre chose qu'un mot court. */
const TOKEN = /^[A-Za-z0-9_-]{8,256}$/;

type Source = URLSearchParams | FormData | Record<string, string | string[] | undefined>;

function read(source: Source, key: string): string | null {
  const raw = source instanceof URLSearchParams || source instanceof FormData ? source.get(key) : source[key];
  const value = Array.isArray(raw) ? raw[0] : raw;
  return typeof value === "string" ? value.trim() : null;
}

function token(raw: string | null): string | null {
  return raw && TOKEN.test(raw) ? raw : null;
}

export interface EmailLink {
  /** Gabarit `token_hash` (le nôtre) : vérifiable depuis n'importe quel navigateur. */
  tokenHash: string | null;
  type: LinkType;
  /** Ancienne forme PKCE (`?code=`) : seulement dans le navigateur qui a demandé le lien. */
  code: string | null;
  next: string | null;
}

/** Ce que porte l'adresse d'un lien (ou le formulaire de son bouton) ; `null` = rien d'utilisable. */
export function readEmailLink(source: Source): EmailLink | null {
  const rawType = read(source, "type") || "email";
  if (!(LINK_TYPES as readonly string[]).includes(rawType)) return null;
  const tokenHash = token(read(source, "token_hash"));
  const code = tokenHash ? null : token(read(source, "code"));
  if (!tokenHash && !code) return null;
  return { tokenHash, type: rawType as LinkType, code, next: safeNextPath(read(source, "next")) };
}

/**
 * Une erreur que Supabase a mise dans l'adresse (ancien lien passé par son `/verify`) : `otp_expired`
 * = lien déjà servi ou expiré. `null` = l'adresse n'en porte pas.
 */
export function linkErrorInUrl(source: Source): LinkFailure | null {
  const code = read(source, "error_code");
  const error = read(source, "error");
  if (!code && !error) return null;
  return code === "otp_expired" || error === "access_denied" ? "used" : "invalid";
}

/** Ce qu'un refus de `verifyOtp` veut dire, pour le message de `/login` (`?error=`). */
export type LinkFailure = "used" | "rate" | "unavailable" | "invalid";

export function linkFailure(error: AuthFailure): LinkFailure {
  const code = error.code ?? "";
  // Supabase ne distingue pas « déjà servi » de « expiré » : 403 otp_expired dans les deux cas.
  if (code === "otp_expired" || error.status === 403) return "used";
  if (error.status === 429 || code.includes("rate_limit")) return "rate";
  // Réseau coupé (statut 0 ou absent) ou panne du service.
  if (!error.status || error.status >= 500) return "unavailable";
  return "invalid";
}

/** Le code tapé ou collé (« 123 456 », « 123-456 ») ; `null` s'il ne fait pas 6 à 10 chiffres. */
export function readCode(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const digits = raw.replace(/[\s-]/g, "");
  return /^\d{6,10}$/.test(digits) ? digits : null;
}

export function codeErrorMessage(error: AuthFailure): string {
  switch (linkFailure(error)) {
    case "used":
      return "Code incorrect ou expiré. Prends celui du dernier e-mail reçu, ou demande un nouveau lien.";
    case "rate":
      return "Trop de tentatives. Attends quelques minutes avant de réessayer.";
    case "unavailable":
      return "Le service de connexion ne répond pas pour l'instant. Réessaie dans un instant.";
    default:
      return "Ce code n'a pas pu être vérifié. Vérifie l'adresse et le code, ou demande un nouveau lien.";
  }
}

/**
 * Chemin de retour demandé par `next` : SEULEMENT un chemin de l'app (jamais une autre origine,
 * jamais `//hôte`, jamais les pages de connexion ni l'API). `null` sinon.
 */
export function safeNextPath(raw: string | null | undefined): string | null {
  if (!raw || raw.length > 512) return null;
  if (!raw.startsWith("/") || raw.startsWith("//") || /[\u0000-\u001f\\]/.test(raw)) return null;
  const base = "https://kairo.invalid";
  let url: URL;
  try {
    url = new URL(raw, base);
  } catch {
    return null;
  }
  if (url.origin !== base) return null;
  if (/^\/(auth|login|api)(\/|$)/.test(url.pathname)) return null;
  return `${url.pathname}${url.search}`;
}

/** Où aller une fois connecté : le consentement OAuth en attente, sinon `next` s'il est sûr, sinon l'accueil. */
export function afterSignIn(consentCookie: string | null | undefined, next: string | null | undefined): string {
  return consentReturnPath(consentCookie) ?? safeNextPath(next) ?? "/";
}

/**
 * Le POST du bouton vient-il de notre page ? L'hôte d'`Origin` est celui que le navigateur a joint
 * (`x-forwarded-host`, sinon `host` : la règle des server actions de Next) ; sans `Origin`
 * (navigateur ancien), `Sec-Fetch-Site` ne doit pas dire le contraire. Ferme la connexion forcée sur
 * le compte d'un autre (un site tiers qui posterait son propre jeton).
 */
export function sameOriginPost(headers: { get(name: string): string | null }): boolean {
  const from = headers.get("origin");
  if (from) {
    const host = (headers.get("x-forwarded-host") ?? headers.get("host") ?? "").split(",")[0].trim();
    try {
      return host !== "" && new URL(from).host === host;
    } catch {
      return false; // « null » et toute valeur illisible
    }
  }
  const site = headers.get("sec-fetch-site");
  return !site || site === "same-origin";
}
