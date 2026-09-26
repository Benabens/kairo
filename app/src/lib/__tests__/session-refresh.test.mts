/**
 * Preuve du correctif « sessions qui expirent » (cf. data-server.ts,
 * supabase-middleware.ts, auth-retry.ts). Lancer : `npm test` (node:test via tsx).
 *
 * 1. Middleware : un access token EXPIRÉ accompagné d'un refresh token est
 *    rafraîchi (POST /token), la réponse porte les nouveaux cookies et n'est
 *    PAS une redirection vers /login.
 * 2. Middleware : un rafraîchissement qui échoue pour cause RÉSEAU redirige
 *    vers /login?error=network SANS purger les cookies.
 * 3. Middleware : un refresh token DÉFINITIVEMENT invalide purge et redirige.
 * 4. Réessai : un 401 « JWT issued at future » (PGRST303) sur la première
 *    lecture est réessayé et réussit — aucune déconnexion.
 */
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { NextRequest } from "next/server";

const SUPABASE_URL = "https://test-project.supabase.co";
const ANON_KEY = "anon-key";
process.env.NEXT_PUBLIC_SUPABASE_URL = SUPABASE_URL;
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = ANON_KEY;
process.env.ALLOWED_EMAIL = "ben@example.com";
delete process.env.DEV_SKIP_AUTH;

const { updateSession } = await import("../supabase-middleware");
const { withClockSkewRetry } = await import("../auth-retry");

const b64url = (obj: unknown) =>
  Buffer.from(JSON.stringify(obj)).toString("base64url");
/** JWT HS256 non signé (signature fictive) : `getClaims` retombe alors sur GET /user, que l'on simule. */
function jwt(payload: Record<string, unknown>): string {
  return `${b64url({ alg: "HS256", typ: "JWT" })}.${b64url(payload)}.sig`;
}
const now = () => Math.floor(Date.now() / 1000);
const USER = { id: "18142fb3-0000-4000-8000-000000000000", email: "ben@example.com", aud: "authenticated", role: "authenticated" };
const EXPIRED = jwt({ ...USER, sub: USER.id, exp: now() - 3600, iat: now() - 7200 });
const FRESH = jwt({ ...USER, sub: USER.id, exp: now() + 3600, iat: now() });

function sessionCookie(access: string, refresh: string): string {
  const session = { access_token: access, refresh_token: refresh, token_type: "bearer", expires_in: 3600, expires_at: now() + (access === EXPIRED ? -3600 : 3600), user: USER };
  return `sb-test-project-auth-token=${encodeURIComponent(JSON.stringify(session))}`;
}

type Fetch = typeof globalThis.fetch;
const realFetch: Fetch = globalThis.fetch;
let calls: string[] = [];
let mode: "ok" | "network" | "revoked" = "ok";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function fakeFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  calls.push(`${init?.method ?? "GET"} ${new URL(url).pathname}`);
  if (url.includes("/auth/v1/token")) {
    if (mode === "network") return Promise.reject(new TypeError("fetch failed"));
    if (mode === "revoked") return Promise.resolve(json({ code: 400, error_code: "refresh_token_not_found", msg: "Invalid Refresh Token: Refresh Token Not Found" }, 400));
    return Promise.resolve(json({ access_token: FRESH, refresh_token: "rt-new", token_type: "bearer", expires_in: 3600, expires_at: now() + 3600, user: USER }));
  }
  if (url.includes("/auth/v1/user")) return Promise.resolve(json(USER));
  return Promise.reject(new Error(`fetch inattendu : ${url}`));
}

before(() => { globalThis.fetch = fakeFetch as Fetch; });
after(() => { globalThis.fetch = realFetch; });
beforeEach(() => { calls = []; mode = "ok"; });

/** Valeur (déchiffrée) du cookie de session posé sur la réponse — @supabase/ssr l'encode en `base64-…`, éventuellement en morceaux `.0`, `.1`. */
function decodedSessionCookie(res: Response): string {
  const raw = res.headers.getSetCookie()
    .filter((c) => c.startsWith("sb-test-project-auth-token"))
    .sort()
    .map((c) => decodeURIComponent(c.split(";")[0].slice(c.indexOf("=") + 1)))
    .join("");
  return raw.startsWith("base64-") ? Buffer.from(raw.slice(7), "base64url").toString("utf8") : raw;
}

const req = (path: string, cookie: string) =>
  new NextRequest(`http://localhost:3005${path}`, { headers: { cookie, host: "localhost:3005" } });

describe("middleware : rafraîchissement d'un access token expiré", () => {
  it("rafraîchit via /token, réécrit les cookies, ne redirige pas", async () => {
    const res = await updateSession(req("/inbox", sessionCookie(EXPIRED, "rt-old")));
    assert.equal(res.status, 200, "pas de redirection");
    assert.ok(calls.includes("POST /auth/v1/token"), `refresh attendu, appels : ${calls.join(", ")}`);
    const setCookie = res.headers.get("set-cookie") ?? "";
    assert.ok(setCookie.includes("sb-test-project-auth-token"), "nouveaux cookies sur la réponse");
    assert.ok(decodedSessionCookie(res).includes("rt-new"), "le nouveau refresh token est posé");
  });

  it("réseau en panne : /login?error=network, cookies CONSERVÉS", async () => {
    mode = "network";
    const res = await updateSession(req("/inbox", sessionCookie(EXPIRED, "rt-old")));
    assert.equal(res.status, 307);
    assert.equal(new URL(res.headers.get("location")!).search, "?error=network");
    const setCookie = res.headers.get("set-cookie") ?? "";
    assert.ok(!/sb-test-project-auth-token=;/.test(setCookie) && !/max-age=0/i.test(setCookie), `aucune purge : ${setCookie}`);
  });

  it("refresh token révoqué : /login?error=session et purge", async () => {
    mode = "revoked";
    const res = await updateSession(req("/inbox", sessionCookie(EXPIRED, "rt-old")));
    assert.equal(res.status, 307);
    assert.equal(new URL(res.headers.get("location")!).search, "?error=session");
    assert.match(res.headers.get("set-cookie") ?? "", /sb-test-project-auth-token=;/);
  });

  it("session valide : passe, aucun appel réseau à /token", async () => {
    const res = await updateSession(req("/inbox", sessionCookie(FRESH, "rt")));
    assert.equal(res.status, 200);
    assert.ok(!calls.includes("POST /auth/v1/token"));
  });

  it("/login avec session valide → redirigé vers /", async () => {
    const res = await updateSession(req("/login", sessionCookie(FRESH, "rt")));
    assert.equal(res.status, 307);
    assert.equal(new URL(res.headers.get("location")!).pathname, "/");
  });
});

describe("réessai borné sur « JWT issued at future » (PGRST303)", () => {
  it("réessaie après un délai puis réussit, sans déconnecter", async () => {
    let n = 0;
    const waits: number[] = [];
    const out = await withClockSkewRetry(
      async () => {
        n++;
        if (n === 1) throw new Error("JWT issued at future");
        return "données";
      },
      { sleep: async (ms) => { waits.push(ms); }, delays: [1000, 2000] },
    );
    assert.equal(out, "données");
    assert.deepEqual(waits, [1000]);
  });

  it("« JWT issued at future » a un budget long (~15 s), une autre erreur d'auth un budget court", async () => {
    const waits: number[] = [];
    await assert.rejects(
      withClockSkewRetry(async () => { throw new Error("JWT issued at future"); }, { sleep: async (ms) => { waits.push(ms); } }),
      /issued at future/,
    );
    assert.deepEqual(waits, [1000, 2000, 3000, 4000, 5000], "5 réessais, 15 s au total");
    const short: number[] = [];
    await assert.rejects(
      withClockSkewRetry(async () => { throw new Error("JWT expired"); }, { sleep: async (ms) => { short.push(ms); } }),
      /expired/,
    );
    assert.deepEqual(short, [1000, 2000]);
  });

  it("épuise le budget puis remonte la dernière erreur d'auth", async () => {
    let n = 0;
    await assert.rejects(
      withClockSkewRetry(async () => { n++; throw new Error("JWT expired"); }, { sleep: async () => {}, delays: [1, 1] }),
      /JWT expired/,
    );
    assert.equal(n, 3);
  });

  it("une erreur NON liée à l'auth remonte immédiatement", async () => {
    let n = 0;
    await assert.rejects(
      withClockSkewRetry(async () => { n++; throw new Error("canceling statement due to statement timeout"); }, { sleep: async () => {} }),
      /statement timeout/,
    );
    assert.equal(n, 1);
  });
});
