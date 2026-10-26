/**
 * Middleware et paywall (chantier perf-2610, 26/10/2026) : la question `kairo_has_access` coûte
 * une requête en série AVANT chaque rendu. Elle n'est plus posée pour les adresses qui restent
 * ouvertes sans abonnement, ni pour les préchargements de Next (ils ne rendent que l'écran de
 * chargement ; la navigation qui suit repasse ici). Une vraie navigation la pose toujours, et un
 * compte sans accès est toujours renvoyé vers la page de paiement. Lancer : `npm test`.
 */
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { NextRequest } from "next/server";

const SUPABASE_URL = "https://test-project.supabase.co";
process.env.NEXT_PUBLIC_SUPABASE_URL = SUPABASE_URL;
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key";
process.env.ALLOWED_EMAIL = "ben@example.com";
process.env.KAIRO_SIGNUP_OPEN = "1";
delete process.env.DEV_SKIP_AUTH;

const { updateSession } = await import("../supabase-middleware");

const b64url = (obj: unknown) => Buffer.from(JSON.stringify(obj)).toString("base64url");
const now = () => Math.floor(Date.now() / 1000);
const USER = { id: "a11ce000-0000-4000-8000-0000000a11ce", email: "alice@example.com", aud: "authenticated", role: "authenticated" };
/** JWT HS256 à signature fictive : `getClaims` retombe sur GET /user, simulé ci-dessous. */
const FRESH = `${b64url({ alg: "HS256", typ: "JWT" })}.${b64url({ ...USER, sub: USER.id, exp: now() + 3600, iat: now() })}.sig`;
const COOKIE = `sb-test-project-auth-token=${encodeURIComponent(
  JSON.stringify({ access_token: FRESH, refresh_token: "rt", token_type: "bearer", expires_in: 3600, expires_at: now() + 3600, user: USER }),
)}`;

type Fetch = typeof globalThis.fetch;
const realFetch: Fetch = globalThis.fetch;
let calls: string[] = [];
let access = false;

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function fakeFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  calls.push(`${init?.method ?? "GET"} ${new URL(url).pathname}`);
  if (url.includes("/auth/v1/user")) return Promise.resolve(json(USER));
  if (url.includes("/rest/v1/rpc/kairo_has_access")) return Promise.resolve(json(access));
  return Promise.reject(new Error(`fetch inattendu : ${url}`));
}

const asked = () => calls.filter((c) => c.endsWith("/rpc/kairo_has_access")).length;
const req = (path: string, headers: Record<string, string> = {}) =>
  new NextRequest(`http://localhost:3005${path}`, { headers: { cookie: COOKIE, host: "localhost:3005", ...headers } });

describe("middleware : la question du paywall, seulement quand elle sert", () => {
  before(() => {
    globalThis.fetch = fakeFetch as Fetch;
    process.env.KAIRO_PAYWALL = "1";
  });
  after(() => {
    globalThis.fetch = realFetch;
    delete process.env.KAIRO_PAYWALL;
  });
  beforeEach(() => {
    calls = [];
    access = false;
  });

  it("une page du shell la pose, et un compte sans accès va à la page de paiement", async () => {
    const res = await updateSession(req("/pipeline"));
    assert.equal(asked(), 1);
    assert.equal(res.status, 307);
    assert.match(res.headers.get("location") ?? "", /\/abonnement$/);
  });

  it("avec accès, la page passe", async () => {
    access = true;
    const res = await updateSession(req("/pipeline"));
    assert.equal(asked(), 1);
    assert.equal(res.headers.get("location"), null);
  });

  it("une adresse ouverte sans abonnement ne la pose pas", async () => {
    for (const path of ["/abonnement", "/legal/cgu", "/aide/extension", "/api/billing/checkout"]) {
      const res = await updateSession(req(path));
      assert.equal(res.headers.get("location"), null, path);
    }
    assert.equal(asked(), 0);
  });

  it("un préchargement de Next ne la pose pas ; la navigation qui suit, si", async () => {
    const prefetch = await updateSession(req("/reglages", { "next-router-prefetch": "1", rsc: "1" }));
    assert.equal(asked(), 0);
    assert.equal(prefetch.headers.get("location"), null);
    const navigation = await updateSession(req("/reglages", { rsc: "1" }));
    assert.equal(asked(), 1);
    assert.match(navigation.headers.get("location") ?? "", /\/abonnement$/);
  });

  it("une action serveur la pose toujours (402 sans accès)", async () => {
    const res = await updateSession(
      new NextRequest("http://localhost:3005/pipeline", { method: "POST", headers: { cookie: COOKIE, host: "localhost:3005", "next-action": "x" } }),
    );
    assert.equal(asked(), 1);
    assert.equal(res.status, 402);
  });
});
