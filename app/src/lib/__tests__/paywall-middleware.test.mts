/**
 * Middleware et paywall (chantier perf-2610, 26/10/2026) : la question `kairo_has_access` coûte
 * une requête en série AVANT chaque rendu, et chaque page préchargeait ~11 liens de la sidebar,
 * chacun avec sa question. Next retire les en-têtes RSC avant le middleware (un préchargement ne s'y
 * reconnaît pas) : un « oui » de la base vaut une minute pour ce compte ; un « non » et une erreur
 * ne sont jamais gardés ; les adresses ouvertes sans abonnement ne posent pas la question. Un compte
 * sans accès est toujours renvoyé vers la page de paiement. Lancer : `npm test`.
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

/** Un compte par cas (la réponse « oui » est gardée par compte). JWT HS256 à signature fictive :
 * `getClaims` retombe sur GET /user, simulé ci-dessous à partir du jeton. */
function cookieFor(id: string): string {
  const user = { id, email: `${id.slice(0, 4)}@example.com`, aud: "authenticated", role: "authenticated" };
  const token = `${b64url({ alg: "HS256", typ: "JWT" })}.${b64url({ ...user, sub: id, exp: now() + 3600, iat: now() })}.sig`;
  return `sb-test-project-auth-token=${encodeURIComponent(
    JSON.stringify({ access_token: token, refresh_token: "rt", token_type: "bearer", expires_in: 3600, expires_at: now() + 3600, user }),
  )}`;
}
const ids = { refused: "aaaa0000-0000-4000-8000-000000000001", granted: "bbbb0000-0000-4000-8000-000000000002", open: "cccc0000-0000-4000-8000-000000000003", action: "dddd0000-0000-4000-8000-000000000004", broken: "eeee0000-0000-4000-8000-000000000005" };

type Fetch = typeof globalThis.fetch;
const realFetch: Fetch = globalThis.fetch;
const realNow = Date.now;
let calls: string[] = [];
let answer: "yes" | "no" | "error" = "no";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function fakeFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  calls.push(`${init?.method ?? "GET"} ${new URL(url).pathname}`);
  if (url.includes("/auth/v1/user")) {
    const auth = new Headers(init?.headers).get("authorization") ?? "";
    const payload = JSON.parse(Buffer.from(auth.replace(/^Bearer /, "").split(".")[1] ?? "", "base64url").toString() || "{}");
    return Promise.resolve(json({ id: payload.sub, email: payload.email, aud: "authenticated", role: "authenticated" }));
  }
  if (url.includes("/rest/v1/rpc/kairo_has_access")) {
    if (answer === "error") return Promise.resolve(json({ code: "XX000", message: "panne" }, 500));
    return Promise.resolve(json(answer === "yes"));
  }
  return Promise.reject(new Error(`fetch inattendu : ${url}`));
}

const asked = () => calls.filter((c) => c.endsWith("/rpc/kairo_has_access")).length;
const req = (who: string, path: string, init: { method?: string; headers?: Record<string, string> } = {}) =>
  new NextRequest(`http://localhost:3005${path}`, { method: init.method, headers: { cookie: cookieFor(who), host: "localhost:3005", ...init.headers } });

describe("middleware : la question du paywall, seulement quand elle sert", () => {
  before(() => {
    globalThis.fetch = fakeFetch as Fetch;
    process.env.KAIRO_PAYWALL = "1";
  });
  after(() => {
    globalThis.fetch = realFetch;
    Date.now = realNow;
    delete process.env.KAIRO_PAYWALL;
  });
  beforeEach(() => {
    calls = [];
    answer = "no";
    Date.now = realNow;
  });

  it("un compte sans accès va à la page de paiement, et le « non » n'est jamais gardé", async () => {
    for (let i = 1; i <= 2; i++) {
      const res = await updateSession(req(ids.refused, "/pipeline"));
      assert.equal(asked(), i);
      assert.equal(res.status, 307);
      assert.match(res.headers.get("location") ?? "", /\/abonnement$/);
    }
  });

  it("un « oui » vaut une minute pour ce compte (préchargements, navigations), puis se redemande", async () => {
    answer = "yes";
    for (const path of ["/pipeline", "/inbox", "/entreprises", "/courrier", "/reglages"]) {
      const res = await updateSession(req(ids.granted, path));
      assert.equal(res.headers.get("location"), null, path);
    }
    assert.equal(asked(), 1);
    const start = realNow();
    Date.now = () => start + 61_000;
    await updateSession(req(ids.granted, "/pipeline"));
    assert.equal(asked(), 2);
  });

  it("une adresse ouverte sans abonnement ne la pose pas", async () => {
    for (const path of ["/abonnement", "/legal/cgu", "/aide/extension", "/api/billing/checkout"]) {
      const res = await updateSession(req(ids.open, path));
      assert.equal(res.headers.get("location"), null, path);
    }
    assert.equal(asked(), 0);
  });

  it("une action serveur la pose (402 sans accès)", async () => {
    const res = await updateSession(req(ids.action, "/pipeline", { method: "POST", headers: { "next-action": "x" } }));
    assert.equal(asked(), 1);
    assert.equal(res.status, 402);
  });

  it("une base en panne laisse passer, sans que ce passage vaille pour la minute suivante", async () => {
    answer = "error";
    const first = await updateSession(req(ids.broken, "/pipeline"));
    assert.equal(first.headers.get("location"), null);
    answer = "no";
    const second = await updateSession(req(ids.broken, "/pipeline"));
    assert.equal(asked(), 2);
    assert.match(second.headers.get("location") ?? "", /\/abonnement$/);
  });
});
