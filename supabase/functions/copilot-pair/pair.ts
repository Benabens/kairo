/**
 * Appairage de l'extension du copilote : le code affiché dans Kairo contre la session de
 * l'extension. Module pur (ni Deno ni Node) — `index.ts` le branche sur l'environnement.
 *
 * Pourquoi une fonction Supabase : créer une session pour un compte demande la clé de service,
 * et elle n'est jamais sur Vercel (CLAUDE.md). Ici elle ne quitte pas Supabase, et elle ne sert
 * qu'après que la BASE a reconnu le code (migration 087 : haché, cinq minutes, un usage, cinq
 * essais). Un appelant sans code valable n'obtient rien, quoi qu'il envoie.
 *
 * Le parcours : code → `copilot_pairing_redeem` (le compte du code, ou rien) → lien de
 * connexion généré sans e-mail (`admin/generate_link`) → vérifié aussitôt (`verify`) : une
 * session Supabase ordinaire, propre à l'extension → rattachée au code (`copilot_pairing_bind`)
 * pour pouvoir être fermée depuis l'app.
 *
 * Rien de ce qui passe ici ne va au journal : ni code, ni adresse, ni jeton — des étapes et
 * des statuts seulement.
 */

export interface PairEnv {
  /** Adresse du projet Supabase (`SUPABASE_URL`). */
  url: string;
  serviceKey: string;
  anonKey: string;
  fetch: typeof fetch;
}

export interface PairedSession {
  access_token: string;
  refresh_token: string;
  expires_at: number | null;
  email: string;
}

const MAX_BODY_BYTES = 1024;
/** Base 32 de Crockford : ni I, ni L, ni O, ni U — rien qui se confonde à la lecture. */
const CODE = /^[0-9A-HJKMNP-TV-Z]{8}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const REFUSED = "Code invalide ou expiré. Demande-en un nouveau dans Kairo.";
const UNREACHABLE = "Kairo est injoignable pour l'instant. Réessaie.";
const LOST = "La connexion n'a pas abouti. Demande un nouveau code dans Kairo.";

/**
 * Le code tel que la personne l'a tapé → son début (qui retrouve la ligne) et sa partie
 * secrète. Tolère la casse, les espaces, le tiret, et les lettres qu'on confond avec un
 * chiffre (O → 0, I et L → 1). null : ce n'est pas un code.
 */
export function parsePairingCode(typed: unknown): { selector: string; verifier: string } | null {
  if (typeof typed !== "string" || typed.length > 32) return null;
  const code = typed.toUpperCase().replace(/[\s‐-―-]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
  return CODE.test(code) ? { selector: code.slice(0, 3), verifier: code.slice(3) } : null;
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function reply(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}

const refusal = (status: number, code: string, message: string): Response => reply(status, { error: { code, message } });

/** Ce que porte un jeton d'accès Supabase, sans le vérifier (il sort de l'auth à l'instant). */
function claimsOf(token: unknown): { sub: string; sessionId: string } | null {
  if (typeof token !== "string") return null;
  try {
    const payload = token.split(".")[1] ?? "";
    const text = atob(payload.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(payload.length / 4) * 4, "="));
    const claims = JSON.parse(new TextDecoder().decode(Uint8Array.from(text, (c) => c.charCodeAt(0)))) as { sub?: unknown; session_id?: unknown };
    return typeof claims.sub === "string" && typeof claims.session_id === "string" && UUID.test(claims.session_id) ? { sub: claims.sub, sessionId: claims.session_id } : null;
  } catch {
    return null;
  }
}

/** Trace d'une étape : son nom et un statut — jamais un contenu (un message d'erreur peut en porter). */
function trace(step: string, outcome: number | string): void {
  console.error(`[copilot-pair] ${step} : ${outcome}`);
}

export async function handlePair(request: Request, env: PairEnv): Promise<Response> {
  if (request.method !== "POST") return refusal(405, "invalid", "Méthode refusée.");
  const text = await request.text().catch(() => "");
  if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) return refusal(413, "invalid", "Requête trop volumineuse.");
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    body = null;
  }
  const code = parsePairingCode(body !== null && typeof body === "object" && !Array.isArray(body) ? (body as { code?: unknown }).code : null);
  if (!code) return refusal(401, "unauthenticated", REFUSED);

  const call = async (step: string, path: string, key: string, payload: unknown, bearer = key): Promise<{ status: number; data: unknown } | null> => {
    try {
      const res = await env.fetch(`${env.url}${path}`, {
        method: "POST",
        headers: { "content-type": "application/json", apikey: key, authorization: `Bearer ${bearer}` },
        ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
      });
      const data: unknown = await res.json().catch(() => null);
      if (!res.ok) trace(step, res.status);
      return { status: res.status, data };
    } catch {
      trace(step, "injoignable");
      return null;
    }
  };

  // 1. La base reconnaît-elle ce code ? Elle seule en décide, et compte les essais.
  const redeemed = await call("échange", "/rest/v1/rpc/copilot_pairing_redeem", env.serviceKey, { p_selector: code.selector, p_verifier_hash: await sha256Hex(code.verifier) });
  if (!redeemed || redeemed.status >= 500) return refusal(503, "server", UNREACHABLE);
  const row = (Array.isArray(redeemed.data) ? redeemed.data[0] : null) as { pairing_id?: unknown; user_id?: unknown; email?: unknown } | null;
  if (redeemed.status !== 200 || !row || typeof row.pairing_id !== "string" || typeof row.user_id !== "string" || typeof row.email !== "string" || row.email === "") {
    if (redeemed.status === 200) trace("échange", "refusé");
    return refusal(401, "unauthenticated", REFUSED);
  }

  // 2. Le code est consommé. Une session pour CE compte : lien généré sans e-mail, vérifié aussitôt.
  const lost = (): Response => refusal(503, "server", LOST);
  const link = await call("lien", "/auth/v1/admin/generate_link", env.serviceKey, { type: "magiclink", email: row.email });
  const hashed = (link?.data ?? {}) as { hashed_token?: unknown; verification_type?: unknown };
  if (!link || link.status !== 200 || typeof hashed.hashed_token !== "string" || hashed.hashed_token === "") {
    if (link?.status === 200) trace("lien", "sans empreinte");
    return lost();
  }
  const verified = await call("vérification", "/auth/v1/verify", env.anonKey, { type: typeof hashed.verification_type === "string" ? hashed.verification_type : "magiclink", token_hash: hashed.hashed_token });
  const session = (verified?.data ?? {}) as { access_token?: unknown; refresh_token?: unknown; expires_at?: unknown; expires_in?: unknown };
  const claims = claimsOf(session.access_token);
  if (!verified || verified.status !== 200 || !claims || typeof session.refresh_token !== "string" || session.refresh_token === "") {
    if (verified?.status === 200) trace("vérification", "sans session");
    return lost();
  }

  // 3. La session doit être celle du compte du code, et rattachée au code — sinon elle est fermée.
  const close = async (): Promise<Response> => {
    await call("fermeture", "/auth/v1/logout?scope=local", env.anonKey, undefined, session.access_token as string);
    return lost();
  };
  if (claims.sub !== row.user_id) {
    trace("session", "autre compte");
    return close();
  }
  // La base répond « vrai » quand la session est rattachée ; « faux » : le code a été révoqué
  // entre-temps. Une session sans appairage ne serait pas déconnectable depuis l'app.
  const bound = await call("rattachement", "/rest/v1/rpc/copilot_pairing_bind", env.serviceKey, { p_pairing_id: row.pairing_id, p_session_id: claims.sessionId });
  if (bound?.status !== 200 || bound.data !== true) {
    if (bound?.status === 200) trace("rattachement", "refusé");
    return close();
  }

  const expiresAt = typeof session.expires_at === "number" ? session.expires_at : typeof session.expires_in === "number" ? Math.floor(Date.now() / 1000) + session.expires_in : null;
  return reply(200, { access_token: session.access_token as string, refresh_token: session.refresh_token, expires_at: expiresAt, email: row.email } satisfies PairedSession);
}
