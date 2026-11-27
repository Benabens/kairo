// « Ne plus recevoir » le résumé du jour : jeton signé (même vecteur que scraper/tests/test_notify.py),
// route publique — GET sans effet, POST un clic (RFC 8058), bouton de la page, jeton faux ou expiré.
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";

const { unsubscribeToken, verifyUnsubscribeToken } = await import("../unsubscribe");
const { isPublicPath } = await import("../auth-guard");
const route = await import("../../app/api/alerts/unsubscribe/route");

const SECRET = "secret-de-test";
const USER = "6b1f8f3e-2d1c-4a6b-9c1e-1f2a3b4c5d6e";
const NOW = new Date("2026-11-24T08:10:00Z");
// Vecteur partagé avec le scraper : s'il change d'un côté, l'autre ne vérifie plus ses liens.
const VECTOR = "v1.6b1f8f3e-2d1c-4a6b-9c1e-1f2a3b4c5d6e.20261124.OnrACCaryfEAliyFgdpz12gCdjGnl7Iv";

describe("jeton de désinscription", () => {
  it("signé de façon déterministe (vecteur partagé avec le scraper)", () => {
    const t = unsubscribeToken(SECRET, USER, NOW);
    assert.match(t, /^v1\.[0-9a-f-]{36}\.20261124\.[A-Za-z0-9_-]{32}$/);
    assert.equal(t, VECTOR);
  });

  it("vérifié : bon compte ; faux, retouché, autre secret, expiré → refusé", () => {
    const t = unsubscribeToken(SECRET, USER, NOW);
    assert.deepEqual(verifyUnsubscribeToken(SECRET, t, NOW), { ok: true, userId: USER });
    assert.deepEqual(verifyUnsubscribeToken("autre", t, NOW), { ok: false, reason: "invalide" });
    assert.deepEqual(verifyUnsubscribeToken(SECRET, t.replace(USER, "00000000-0000-4000-8000-000000000000"), NOW), { ok: false, reason: "invalide" });
    assert.deepEqual(verifyUnsubscribeToken(SECRET, "", NOW), { ok: false, reason: "invalide" });
    assert.deepEqual(verifyUnsubscribeToken("", t, NOW), { ok: false, reason: "invalide" });
    assert.deepEqual(verifyUnsubscribeToken(SECRET, t, new Date("2027-11-25T08:10:00Z")), { ok: false, reason: "expiré" });
  });

  it("la page et la route sont publiques (aucune session dans un lien d'e-mail)", () => {
    assert.ok(isPublicPath("/desinscription") && isPublicPath("/api/alerts/unsubscribe"));
  });
});

describe("route /api/alerts/unsubscribe", () => {
  const realFetch = globalThis.fetch;
  const calls: Array<{ url: string; body: unknown }> = [];
  const env = { KAIRO_UNSUB_SECRET: SECRET, NEXT_PUBLIC_SUPABASE_URL: "https://db.test", NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon", BILLING_RPC_SECRET: "rpc" };
  for (const [k, v] of Object.entries(env)) process.env[k] = v;
  const stub = (async (url: string, init: RequestInit) => {
    calls.push({ url: String(url), body: JSON.parse(String(init.body)) });
    return new Response("true", { status: 200 });
  }) as typeof fetch;
  globalThis.fetch = stub;
  afterEach(() => {
    calls.length = 0;
    globalThis.fetch = stub;
  });
  const token = unsubscribeToken(SECRET, USER, new Date());
  const base = "https://app.test/api/alerts/unsubscribe";
  const oneClick = () => new URLSearchParams({ "List-Unsubscribe": "One-Click" });

  it("GET : aucun effet, renvoi vers la page à bouton", () => {
    const res = route.GET(new Request(`${base}?t=${token}`));
    assert.equal(res.status, 303);
    assert.equal(res.headers.get("location"), `https://app.test/desinscription?t=${encodeURIComponent(token)}`);
    assert.equal(calls.length, 0);
  });

  it("POST un clic (RFC 8058) : éteint le compte signé, 200", async () => {
    const res = await route.POST(new Request(`${base}?t=${token}`, { method: "POST", body: oneClick() }));
    assert.equal(res.status, 200);
    assert.deepEqual(calls, [{ url: "https://db.test/rest/v1/rpc/kairo_alert_unsubscribe", body: { p_secret: "rpc", p_user: USER } }]);
  });

  it("POST du bouton de la page : 303 vers l'issue", async () => {
    const res = await route.POST(new Request(base, { method: "POST", body: new URLSearchParams({ t: token }) }));
    assert.equal(res.status, 303);
    assert.equal(res.headers.get("location"), "https://app.test/desinscription?etat=fait");
  });

  it("jeton faux : rien n'est appelé ; jeton expiré : dit expiré", async () => {
    const bad = await route.POST(new Request(`${base}?t=v1.x.y.z`, { method: "POST", body: oneClick() }));
    assert.equal(bad.status, 400);
    const old = unsubscribeToken(SECRET, USER, new Date(Date.now() - 400 * 86_400_000));
    const res = await route.POST(new Request(base, { method: "POST", body: new URLSearchParams({ t: old }) }));
    assert.equal(res.headers.get("location"), "https://app.test/desinscription?etat=expire");
    assert.equal(calls.length, 0);
  });

  it("base qui refuse : « indisponible », jamais « fait »", async () => {
    globalThis.fetch = (async () => new Response("err", { status: 500 })) as typeof fetch;
    const res = await route.POST(new Request(base, { method: "POST", body: new URLSearchParams({ t: token }) }));
    assert.equal(res.headers.get("location"), "https://app.test/desinscription?etat=indisponible");
  });

  it("après les tests : fetch rendu", () => {
    globalThis.fetch = realFetch;
    assert.equal(globalThis.fetch, realFetch);
  });
});
