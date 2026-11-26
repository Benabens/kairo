/**
 * Consentement OAuth du serveur MCP de Kairo (mcp/docs/s3.md, mcp/docs/mise-en-service.md).
 *
 * Supabase Auth (serveur OAuth 2.1) renvoie la personne sur `/oauth/consent?authorization_id=…`
 * (« Authorization Path » du réglage OAuth Server, ajouté à la Site URL `https://app.kairocareer.app`).
 * La page lit la demande (`auth.oauth.getAuthorizationDetails`), montre le client, son adresse de
 * retour et ce qu'il pourra faire, puis approuve ou refuse (`approveAuthorization` /
 * `denyAuthorization`) ; Supabase rend l'adresse du client, code d'autorisation ou refus compris.
 *
 * Module PUR (aucun import serveur) : la page, l'action et les Réglages s'en servent, les tests
 * l'appellent avec un faux client.
 *
 * Règles :
 * - réservé aux comptes qui ont accès à Kairo (abonnement en cours ou propriétaire, même règle que
 *   le serveur MCP) : `kairo_has_access()` doit répondre VRAI — une panne ferme, jamais l'inverse
 *   (contrairement à l'écran du paywall, `accessFrom`, qui laisse la base décider) ;
 * - ce que le client pourra faire est dit par Kairo, pas par le client : les portées OAuth de
 *   Supabase (`openid`, `email`…) ne règlent que le jeton d'identité, l'accès réel est celui des
 *   outils du serveur MCP (lecture ; écritures toujours confirmées par la personne) ;
 * - nom, logo et site sont DÉCLARÉS par l'application (enregistrement dynamique ouvert) : la page
 *   le dit, et montre l'adresse de retour, la seule chose que Supabase vérifie.
 */
import type { OAuthAuthorizationDetails, OAuthGrant, SupabaseClient } from "@supabase/supabase-js";

export const CONSENT_PATH = "/oauth/consent";

/** Cookie qui ramène sur le consentement après la connexion (10 min, posé par le middleware). */
export const CONSENT_RETURN_COOKIE = "kairo_oauth_return";
export const CONSENT_RETURN_MAX_AGE_S = 600;

const AUTHORIZATION_ID = /^[A-Za-z0-9._~-]{1,200}$/;

/** Identifiant d'autorisation reçu dans l'adresse : jamais utilisé sans passer par ici. */
export function parseAuthorizationId(raw: unknown): string | null {
  const v = Array.isArray(raw) ? raw[0] : raw;
  return typeof v === "string" && AUTHORIZATION_ID.test(v) ? v : null;
}

/** Chemin du consentement pour un identifiant valide. */
export function consentPath(authorizationId: string): string {
  return `${CONSENT_PATH}?authorization_id=${encodeURIComponent(authorizationId)}`;
}

/**
 * Chemin de retour après la connexion : SEULEMENT `/oauth/consent?authorization_id=<id valide>`
 * (jamais une adresse externe, jamais un autre chemin — pas de redirection ouverte).
 */
export function consentReturnPath(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let value: string;
  try {
    value = decodeURIComponent(raw);
  } catch {
    return null;
  }
  const m = /^\/oauth\/consent\?authorization_id=([A-Za-z0-9._~%-]{1,600})$/.exec(value);
  if (!m) return null;
  let id: string;
  try {
    id = decodeURIComponent(m[1]);
  } catch {
    return null;
  }
  return parseAuthorizationId(id) ? consentPath(id) : null;
}

/** Où aller après la connexion : le consentement en attente (cookie valide), sinon l'accueil. */
export function afterLoginPath(cookieValue: string | null | undefined): string {
  return consentReturnPath(cookieValue) ?? "/";
}

/** Ce que le client pourra faire : les outils du serveur MCP (mcp/src/capabilities/tools). */
// Tenu à jour avec les outils (revue de la phase 9, 15/11) ; même liste sur /mcp (lib/mcp/guide.ts).
export const MCP_CAN = [
  "Lire tes offres, leur note et sa raison, tes candidatures, tes échéances, tes entretiens, tes questions d'entraînement, ta veille compétences, ton Réseau, le courrier que Kairo a trié et les lignes de Mon CV.",
  // La confirmation est une question que Kairo pose PAR le client : un client honnête te la montre,
  // un client malveillant peut y répondre seul (prelaunch du 27/10, O3). Ne pas promettre plus.
  // Sans confirmation : réglage du compte (`mcp_preference.confirm_writes`, Réglages › Applications connectées).
  "Ajouter une offre à ta Wishlist ou la mettre de côté, changer l'étape d'une candidature, y ajouter une note, ajouter un contact ou un entretien, trier ton courrier à vérifier, lancer la préparation d'un dossier ou le jury de ton CV, garder un post dans ta veille compétences ou compléter la préparation d'une entreprise. Par défaut, Kairo te demande de confirmer chaque modification (tu peux l'en dispenser dans Réglages › Applications connectées), et la plupart s'annulent pendant 7 jours ; une application malveillante pourrait répondre à ta place, n'autorise que celles que tu as lancées toi-même.",
  // `noter_reponse`, `ecrire_cours` et `ajouter_au_cours` sont « solo » (ToolDefinition.solo, mcp/docs/confirmation.md § 4) : le dire ici.
  "T'entraîner : te poser la question qui revient aujourd'hui, la juger contre ton cours, noter ta réponse de 1 à 4 et compléter ton cours avec tes mots (un ajout daté ou une réécriture). Ces écritures se font sans te demander ; elles ne touchent que ton entraînement et tes cours, et s'annulent pendant 7 jours.",
] as const;

/** Ce qu'il ne pourra jamais faire. */
export const MCP_CANNOT = [
  "Envoyer une candidature ou un message à ta place.",
  "Lire tes réponses sensibles (droit au travail, diversité), le contenu de tes e-mails, les coordonnées de ton CV ni tes fichiers.",
  "Utiliser Kairo sans ton abonnement.",
] as const;

const SCOPE_LABELS: Record<string, string> = {
  openid: "Confirmer que c'est bien ton compte Kairo",
  email: "Ton adresse e-mail",
  profile: "Ton nom de profil",
  phone: "Ton numéro de téléphone, s'il est renseigné",
};

/** Portées demandées, en français ; une portée inconnue est montrée telle quelle, jamais cachée. */
export function describeScopes(scope: string | null | undefined): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const s of (scope ?? "").split(/\s+/).filter(Boolean)) {
    if (seen.has(s)) continue;
    seen.add(s);
    out.push(SCOPE_LABELS[s] ?? `Portée « ${s.slice(0, 60)} »`);
  }
  return out;
}

export interface RedirectView {
  /** Adresse complète, telle que l'application l'a enregistrée. */
  full: string;
  /** Hôte (`localhost` pour une adresse locale, schéma pour une application mobile). */
  where: string;
  local: boolean;
  /** Adresse en clair hors de cet ordinateur : le code d'autorisation passerait sans chiffrement. */
  insecure: boolean;
}

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

export function describeRedirect(uri: string): RedirectView {
  try {
    const u = new URL(uri);
    const local = LOOPBACK.has(u.hostname);
    if (u.protocol === "https:" || u.protocol === "http:") {
      return { full: uri, where: local ? "localhost" : u.host, local, insecure: u.protocol === "http:" && !local };
    }
    // Schéma d'application (com.exemple:/callback) : on montre le schéma.
    return { full: uri, where: u.protocol.replace(/:$/, ""), local: false, insecure: false };
  } catch {
    return { full: uri, where: uri.slice(0, 80), local: false, insecure: true };
  }
}

/**
 * Adresses de retour exactes des clients hébergés (Claude par Anthropic, ChatGPT par OpenAI). Le nom
 * et le logo sont déclarés par l'application (enregistrement dynamique) ; l'adresse de retour, elle,
 * est vérifiée par Supabase : c'est la seule chose qui permet de reconnaître le client. Les clients
 * qui reviennent en localhost (Claude Code, Codex, Cursor…) ne sont pas reconnaissables ainsi et
 * restent « non vérifiés ».
 */
const RECOGNIZED_REDIRECTS: Record<string, string> = {
  "https://claude.ai/api/mcp/auth_callback": "Claude (claude.ai)",
  "https://claude.com/api/mcp/auth_callback": "Claude (claude.com)",
  "https://chatgpt.com/connector_platform_oauth_redirect": "ChatGPT",
};

/**
 * ChatGPT (connecteurs, mode développeur) : `https://chatgpt.com/connector/oauth/<identifiant>`,
 * un seul segment, rien après (ni chemin, ni requête, ni fragment), hôte exact sans port ni
 * identifiants. Testé sur la chaîne brute : `new URL` normaliserait `..`, `%2F` ou la casse.
 */
const CHATGPT_CONNECTOR_REDIRECT = /^https:\/\/chatgpt\.com\/connector\/oauth\/[A-Za-z0-9_-]{1,128}$/;

/** Libellé du client reconnu à son adresse de retour exacte, ou null. */
export function recognizedClient(redirectUri: string | null | undefined): string | null {
  if (!redirectUri) return null;
  if (Object.prototype.hasOwnProperty.call(RECOGNIZED_REDIRECTS, redirectUri)) return RECOGNIZED_REDIRECTS[redirectUri];
  return CHATGPT_CONNECTOR_REDIRECT.test(redirectUri) ? "ChatGPT" : null;
}

/** Logo seulement en https ; sinon la page montre l'initiale. */
export function safeLogo(uri: string | null | undefined): string | null {
  if (!uri) return null;
  try {
    const u = new URL(uri);
    return u.protocol === "https:" ? u.href : null;
  } catch {
    return null;
  }
}

/** Site déclaré par l'application, en https ou http (affiché, jamais suivi par Kairo). */
export function siteHost(uri: string | null | undefined): string | null {
  if (!uri) return null;
  try {
    const u = new URL(uri);
    return u.protocol === "https:" || u.protocol === "http:" ? u.host : null;
  } catch {
    return null;
  }
}

/** Nom affichable : une ligne, sans caractère de contrôle, borné. */
export function clientName(name: string | null | undefined): string {
  const clean = (name ?? "").replace(/[\p{Cc}\p{Cf}]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 80);
  return clean || "Application sans nom";
}

export function initialOf(name: string): string {
  return (name.trim()[0] ?? "?").toUpperCase();
}

/* ------------------------------------------------------------------ */
/* Lecture et décision (client du compte injecté)                     */
/* ------------------------------------------------------------------ */

type OAuthClientLike = Pick<SupabaseClient, "rpc"> & {
  auth: { oauth: Pick<SupabaseClient["auth"]["oauth"], "getAuthorizationDetails" | "approveAuthorization" | "denyAuthorization" | "listGrants" | "revokeGrant"> };
};

/** Accès à Kairo pour le consentement : seul un VRAI explicite ouvre. */
export async function consentAccess(sb: Pick<SupabaseClient, "rpc">): Promise<boolean> {
  try {
    const { data, error } = await sb.rpc("kairo_has_access");
    return !error && data === true;
  } catch {
    return false;
  }
}

export interface ConsentView {
  authorizationId: string;
  client: { id: string; name: string; initial: string; logo: string | null; site: string | null };
  redirect: RedirectView;
  scopes: string[];
  email: string | null;
}

export type ConsentLoad =
  | { kind: "consent"; view: ConsentView }
  | { kind: "redirect"; url: string }
  | { kind: "error"; message: string };

export const CONSENT_EXPIRED =
  "Cette demande d'accès a expiré ou a déjà reçu une réponse. Relance la connexion depuis ton application.";
export const CONSENT_UNAVAILABLE = "Kairo ne peut pas lire cette demande pour l'instant. Réessaie dans un instant.";
export const CONSENT_NO_ACCESS =
  "L'accès d'une application à Kairo est réservé aux abonnés. Abonne-toi, puis relance la connexion depuis ton application.";

/** Adresse de retour fournie par Supabase : absolue, http(s) ou schéma d'application, jamais `javascript:`. */
export function safeRedirectUrl(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw) return null;
  try {
    const u = new URL(raw);
    if (["javascript:", "data:", "vbscript:", "file:", "blob:"].includes(u.protocol)) return null;
    return u.href;
  } catch {
    return null;
  }
}

function errorStatus(err: unknown): number | null {
  const s = (err as { status?: unknown } | null)?.status;
  return typeof s === "number" ? s : null;
}

export async function loadConsent(sb: OAuthClientLike, authorizationId: string): Promise<ConsentLoad> {
  let res: Awaited<ReturnType<OAuthClientLike["auth"]["oauth"]["getAuthorizationDetails"]>>;
  try {
    res = await sb.auth.oauth.getAuthorizationDetails(authorizationId);
  } catch {
    return { kind: "error", message: CONSENT_UNAVAILABLE };
  }
  if (res.error || !res.data) {
    const status = errorStatus(res.error);
    return { kind: "error", message: status !== null && status >= 500 ? CONSENT_UNAVAILABLE : CONSENT_EXPIRED };
  }
  const data = res.data;
  if (!("authorization_id" in data)) {
    // Déjà autorisé pour ces portées : Supabase rend directement l'adresse du client.
    const url = safeRedirectUrl(data.redirect_url);
    return url ? { kind: "redirect", url } : { kind: "error", message: CONSENT_EXPIRED };
  }
  const d = data as OAuthAuthorizationDetails;
  const name = clientName(d.client?.name);
  return {
    kind: "consent",
    view: {
      authorizationId: d.authorization_id,
      client: { id: d.client?.id ?? "", name, initial: initialOf(name), logo: safeLogo(d.client?.logo_uri), site: siteHost(d.client?.uri) },
      redirect: describeRedirect(d.redirect_uri ?? ""),
      scopes: describeScopes(d.scope),
      email: d.user?.email ?? null,
    },
  };
}

export type ConsentDecision = "approve" | "deny";

export function parseDecision(raw: unknown): ConsentDecision | null {
  return raw === "approve" || raw === "deny" ? raw : null;
}

export type DecisionResult = { ok: true; url: string } | { ok: false; error: string };

/**
 * Autoriser ou refuser. Autoriser exige l'accès à Kairo, revérifié ICI (jamais la page seule) ;
 * refuser est toujours permis (le client reçoit `access_denied` au lieu d'attendre).
 */
export async function decideConsent(sb: OAuthClientLike, authorizationId: string, decision: ConsentDecision): Promise<DecisionResult> {
  if (decision === "approve" && !(await consentAccess(sb))) return { ok: false, error: CONSENT_NO_ACCESS };
  let res: Awaited<ReturnType<OAuthClientLike["auth"]["oauth"]["approveAuthorization"]>>;
  try {
    res =
      decision === "approve"
        ? await sb.auth.oauth.approveAuthorization(authorizationId, { skipBrowserRedirect: true })
        : await sb.auth.oauth.denyAuthorization(authorizationId, { skipBrowserRedirect: true });
  } catch {
    return { ok: false, error: CONSENT_UNAVAILABLE };
  }
  if (res.error || !res.data) {
    const status = errorStatus(res.error);
    return { ok: false, error: status !== null && status >= 500 ? CONSENT_UNAVAILABLE : CONSENT_EXPIRED };
  }
  const url = safeRedirectUrl(res.data.redirect_url);
  return url ? { ok: true, url } : { ok: false, error: CONSENT_EXPIRED };
}

/* ------------------------------------------------------------------ */
/* Réglages › Applications connectées                                  */
/* ------------------------------------------------------------------ */

export interface ConnectedApp {
  clientId: string;
  name: string;
  initial: string;
  logo: string | null;
  site: string | null;
  grantedAt: string;
  scopes: string[];
}

export type ConnectedAppsState = { ok: true; apps: ConnectedApp[] } | { ok: false; error: string };

export const APPS_UNAVAILABLE = "Liste des applications illisible pour l'instant.";

export function toConnectedApp(g: OAuthGrant): ConnectedApp {
  const name = clientName(g.client?.name);
  return {
    clientId: g.client?.id ?? "",
    name,
    initial: initialOf(name),
    logo: safeLogo(g.client?.logo_uri),
    site: siteHost(g.client?.uri),
    grantedAt: g.granted_at,
    scopes: describeScopes((g.scopes ?? []).join(" ")),
  };
}

export async function listConnectedApps(sb: OAuthClientLike): Promise<ConnectedAppsState> {
  try {
    const { data, error } = await sb.auth.oauth.listGrants();
    if (error) {
      // Serveur OAuth pas encore activé sur le projet : aucune application, rien d'alarmant.
      return errorStatus(error) === 404 ? { ok: true, apps: [] } : { ok: false, error: APPS_UNAVAILABLE };
    }
    const apps = (data ?? []).map(toConnectedApp).filter((a) => a.clientId);
    apps.sort((a, b) => (a.grantedAt < b.grantedAt ? 1 : a.grantedAt > b.grantedAt ? -1 : 0));
    return { ok: true, apps };
  } catch {
    return { ok: false, error: APPS_UNAVAILABLE };
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Révoquer : toujours permis, abonnement ou non (comme déconnecter Gmail). */
export async function revokeConnectedApp(sb: OAuthClientLike, clientId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!UUID.test(clientId)) return { ok: false, error: "Application inconnue." };
  try {
    const { error } = await sb.auth.oauth.revokeGrant({ clientId });
    if (error) return { ok: false, error: "Révocation impossible pour l'instant. Réessaie dans un instant." };
    return { ok: true };
  } catch {
    return { ok: false, error: "Révocation impossible pour l'instant. Réessaie dans un instant." };
  }
}
