/**
 * « Connecter Gmail » (migration 177, docs/MAIL-CONNECT.md) — module PUR : l'état de la boîte
 * connectée d'un compte, l'adresse d'autorisation de Google, et ce qu'on en dit à l'écran.
 *
 * Lecture seule (`gmail.readonly`, rien d'autre), autorisation côté serveur (PKCE + état signé),
 * jeton de rafraîchissement scellé hors de la base : `mail-gmail-server.ts`. Lecture par le
 * worker : `scraper/mail/connect.py`.
 */
import { PRO_ONLY } from "./paywall";
import { fmtDay } from "./timeline";

export const GMAIL_SCOPE = "https://www.googleapis.com/auth/gmail.readonly";
export const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
/** Le cookie de l'autorisation en cours (état + vérificateur PKCE, scellés), dix minutes. */
export const GMAIL_STATE_COOKIE = "kairo_gmail_oauth";
export const GMAIL_STATE_TTL_S = 600;
/** Connexion lancée depuis l'accueil (`?from=bienvenue`) : le retour y ramène, à l'étape « Connecter ». */
export const GMAIL_BACK_COOKIE = "kairo_gmail_back";

/** Où revenir après Google : le Courrier, ou l'accueil quand c'est de là que la connexion est partie. */
export function gmailReturnPath(from: string | null | undefined, result: string): string {
  return from === "bienvenue" ? `/bienvenue?step=connecter&gmail=${result}` : `/courrier?gmail=${result}`;
}

export interface GmailBox {
  address: string | null;
  connectedAt: string;
  backfillSince: string | null;
  backfillUntil: string | null;
  backfillDoneAt: string | null;
  backfillRead: number;
  backfillFound: number;
  error: string | null;
}

export interface GmailState {
  /** La 177 est appliquée (la table et ses fonctions répondent). */
  available: boolean;
  /** Le client Google et la clé de scellement sont posés sur le serveur. */
  configured: boolean;
  box: GmailBox | null;
  /** Les places : plafond et prises (100 tant que Google n'a pas vérifié l'application). */
  slots: { cap: number; used: number } | null;
}

export const GMAIL_OFF: GmailState = { available: false, configured: false, box: null, slots: null };

const str = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);

export function parseGmailBox(raw: unknown): GmailBox | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const connectedAt = str(r.connected_at);
  if (!connectedAt) return null;
  return {
    address: str(r.address),
    connectedAt,
    backfillSince: str(r.backfill_since),
    backfillUntil: str(r.backfill_until),
    backfillDoneAt: str(r.backfill_done_at),
    backfillRead: num(r.backfill_read),
    backfillFound: num(r.backfill_found),
    error: str(r.error),
  };
}

/** Plus de place (et pas déjà connectée) : le bouton propose l'adresse de suivi. */
export function gmailFull(state: GmailState): boolean {
  return !state.box && !!state.slots && state.slots.used >= state.slots.cap;
}

export const GMAIL_RECONNECT_ERROR = "Autorisation Gmail retirée ou expirée : reconnecte Gmail dans Courrier";

/** Seule une révocation/expiration déclenche l'alerte globale ; un débit limité reste transitoire. */
export function gmailNeedsReconnect(box: GmailBox | null): boolean {
  return box?.error === GMAIL_RECONNECT_ERROR;
}

const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? "s" : ""}`;

/** « Rattrapage depuis le 1 juil. : jusqu'au 12 sept. pour l'instant · 120 e-mails relus, 9 candidatures trouvées ». */
export function backfillLine(box: GmailBox): string {
  const since = box.backfillSince ? `depuis le ${fmtDay(box.backfillSince)}` : "des mois passés";
  const counts =
    box.backfillRead > 0 || box.backfillFound > 0
      ? ` · ${plural(box.backfillRead, "e-mail")} relu${box.backfillRead > 1 ? "s" : ""}, ${plural(box.backfillFound, "candidature")} trouvée${box.backfillFound > 1 ? "s" : ""}`
      : "";
  if (box.backfillDoneAt) return `Rattrapage ${since} : terminé${counts}`;
  if (box.backfillUntil) return `Rattrapage ${since} : jusqu'au ${fmtDay(box.backfillUntil)} pour l'instant${counts}`;
  return `Rattrapage ${since} : il démarre à la première lecture`;
}

/** L'adresse de la page d'autorisation de Google : lecture seule, jeton de rafraîchissement, PKCE. */
export function authUrl(input: { clientId: string; redirectUri: string; state: string; challenge: string }): string {
  const params = new URLSearchParams({
    client_id: input.clientId,
    redirect_uri: input.redirectUri,
    response_type: "code",
    scope: GMAIL_SCOPE,
    access_type: "offline",
    // Toujours l'écran de consentement : Google ne rend un jeton de rafraîchissement qu'ainsi.
    prompt: "consent",
    include_granted_scopes: "false",
    code_challenge: input.challenge,
    code_challenge_method: "S256",
    state: input.state,
  });
  return `${GOOGLE_AUTH_URL}?${params.toString()}`;
}

/** Le jeton ne doit donner QUE la lecture de Gmail : autre chose, il est refusé. */
export function scopeIsReadOnly(granted: string): boolean {
  const scopes = granted.split(/\s+/).filter(Boolean);
  return scopes.length === 1 && scopes[0] === GMAIL_SCOPE;
}

/** Ce que l'autorisation a donné (`/courrier?gmail=…`), dit en clair. */
export const CONNECT_RESULT = {
  connected: "Gmail connecté : Kairo lit ta boîte en lecture seule, et rattrape les mois passés.",
  disconnected: "Gmail déconnecté : l'accès est retiré chez Google dans les minutes qui suivent, le jeton est effacé.",
  denied: "Connexion annulée : rien n'a été lu.",
  scope: "Connexion refusée : il faut cocher « Afficher vos e-mails » et rien d'autre. Recommence.",
  full: "La connexion Gmail est complète pour l'instant : utilise l'adresse de suivi.",
  paywall: `${PRO_ONLY} : la connexion Gmail en fait partie.`,
  busy: "Trop de tentatives : réessaie dans une heure.",
  unavailable: "La connexion Gmail n'est pas encore ouverte.",
  paused: "La synchronisation avec Gmail est momentanément en pause. Réessaie un peu plus tard.",
  error: "La connexion a échoué : réessaie. Rien n'a été gardé.",
} as const;

export type ConnectResult = keyof typeof CONNECT_RESULT;

export function connectResult(raw: string | null | undefined): ConnectResult | null {
  return raw && Object.hasOwn(CONNECT_RESULT, raw) ? (raw as ConnectResult) : null;
}

/** Les places rendues par `mail_gmail_slots` (177) ; null si la réponse n'a pas la forme attendue. */
export function parseSlots(data: unknown): { cap: number; used: number; mine: boolean; connected: boolean } | null {
  const row = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | null | undefined;
  if (!row || typeof row.cap !== "number" || typeof row.used !== "number") return null;
  return { cap: row.cap, used: row.used, mine: row.mine === true, connected: row.connected === true };
}
