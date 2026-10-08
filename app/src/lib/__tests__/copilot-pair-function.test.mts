/** Appairage de l'extension — la fonction Supabase `copilot-pair` (supabase/functions), seule à
 * tenir la clé de service : elle échange le code tapé dans le panneau contre la session de
 * l'extension. Éprouvée ici à son interface (`handlePair` : une requête, une réponse) devant un
 * faux Supabase qui tient la place de la base (vérification du code, migration 087) et de
 * l'auth (lien généré, puis vérifié). Le vrai contrôle du code est en SQL, prouvé par
 * scraper/tests/test_copilot_pairing_db.py. `npm test`. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, it } from "node:test";

const { handlePair, parsePairingCode } = await import("../../../../supabase/functions/copilot-pair/pair");

const URL_ = "https://test-project.supabase.co";
const SERVICE = "cle-de-service-jamais-rendue";
const ANON = "cle-anon";
const BEN = "18142fb3-2c50-439b-b672-07f75ea2f332";
const PAIRING = "0d0c0b0a-0000-4000-8000-000000000087";
const SESSION = "5e551000-0000-4000-8000-000000000001";

const b64 = (value: unknown): string => Buffer.from(JSON.stringify(value)).toString("base64url");
const jwt = (claims: Record<string, unknown>): string => `${b64({ alg: "ES256" })}.${b64(claims)}.signature`;
const sha = (text: string): string => createHash("sha256").update(text).digest("hex");

interface Call { url: string; method: string; headers: Record<string, string>; body: unknown }

/** Le faux Supabase : ce que la base et l'auth répondent, et tout ce qui leur a été demandé. */
function supabase(over: Partial<Record<"redeem" | "link" | "verify" | "bind" | "logout", () => Response | Promise<Response>>> = {}) {
  const calls: Call[] = [];
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const access = jwt({ sub: BEN, session_id: SESSION, email: "ben@example.com" });
  const routes: Record<string, () => Response | Promise<Response>> = {
    "/rest/v1/rpc/copilot_pairing_redeem": over.redeem ?? (() => json([{ pairing_id: PAIRING, user_id: BEN, email: "ben@example.com" }])),
    "/auth/v1/admin/generate_link": over.link ?? (() => json({ id: BEN, email: "ben@example.com", hashed_token: "empreinte-du-lien", verification_type: "magiclink", action_link: "https://x/verify?token=empreinte-du-lien" })),
    "/auth/v1/verify": over.verify ?? (() => json({ access_token: access, refresh_token: "rafraichissement-de-l-extension", expires_at: 1791500000, expires_in: 3600, token_type: "bearer", user: { id: BEN, email: "ben@example.com" } })),
    "/rest/v1/rpc/copilot_pairing_bind": over.bind ?? (() => json(true)),
    "/auth/v1/logout": over.logout ?? (() => new Response(null, { status: 204 })),
  };
  const fetch = async (input: string | URL | Request, init: RequestInit = {}): Promise<Response> => {
    const url = new URL(String(input));
    calls.push({ url: url.pathname + url.search, method: init.method ?? "GET", headers: Object.fromEntries(new Headers(init.headers).entries()), body: init.body ? JSON.parse(String(init.body)) : null });
    const route = routes[url.pathname];
    return route ? route() : json({ message: "inconnu" }, 404);
  };
  return { calls, env: { url: URL_, serviceKey: SERVICE, anonKey: ANON, fetch: fetch as typeof globalThis.fetch }, access };
}

const ask = (body: unknown, init: RequestInit = {}): Request =>
  new Request("https://test-project.supabase.co/functions/v1/copilot-pair", { method: "POST", headers: { "content-type": "application/json" }, body: typeof body === "string" ? body : JSON.stringify(body), ...init });

const REFUSED = { error: { code: "unauthenticated", message: "Code invalide ou expiré. Demande-en un nouveau dans Kairo." } };

let logged: string[];
const real = { log: console.log, warn: console.warn, error: console.error };
beforeEach(() => {
  logged = [];
  for (const level of ["log", "warn", "error"] as const) console[level] = (...args: unknown[]) => void logged.push(args.map(String).join(" "));
});
afterEach(() => Object.assign(console, real));

describe("le code tapé dans le panneau", () => {
  it("se lit comme il a été affiché, malgré la casse, les espaces, le tiret et les lettres qui se confondent", () => {
    const expected = { selector: "K7Q", verifier: "F2M0W" };
    for (const typed of ["K7QF-2M0W", "k7qf2m0w", " K7QF 2M0W ", "k7qf-2mOw", "K7QF–2M0W"]) assert.deepEqual(parsePairingCode(typed), expected, typed);
    // I et L se lisent 1 ; O se lit 0 ; U n'existe pas dans un code.
    assert.deepEqual(parsePairingCode("ILO1-0000"), { selector: "110", verifier: "10000" });
    for (const typed of ["", "K7QF-2M0", "K7QF-2M0WX", "K7QF-2M0U", "K7QF_2M0W", "12345678901234567890", null, 12345678, { code: "K7QF-2M0W" }]) assert.equal(parsePairingCode(typed), null, String(typed));
  });
});

describe("l'app et la fonction lisent les codes de la même façon", () => {
  it("un code tiré par l'app est relu à l'identique par la fonction, et tout ce que l'une refuse, l'autre le refuse", async () => {
    const C = await import("../copilot");
    let seed = 7;
    const draw = (max: number): number => (seed = (seed * 1103515245 + 12345) % 2147483648) % max;
    for (let i = 0; i < 200; i += 1) {
      const made = C.newPairingCode(draw);
      assert.match(made.code, /^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/);
      assert.deepEqual(parsePairingCode(made.code), { selector: made.selector, verifier: made.verifier });
      assert.deepEqual(C.parsePairingCode(made.code.toLowerCase()), { selector: made.selector, verifier: made.verifier });
    }
    for (const typed of ["K7QF-2M0W", "k7qf 2mOw", "ILO1-0000", "", "K7QF-2M0", "K7QF-2M0U", "K7QF_2M0W", "K7QF–2M0W", null, 12345678, "x".repeat(40)]) {
      assert.deepEqual(C.parsePairingCode(typed), parsePairingCode(typed), String(typed));
    }
    // Les 32 signes de l'alphabet, tous distincts, aucun qui se confonde.
    assert.equal(new Set(C.PAIRING_ALPHABET).size, 32);
    assert.doesNotMatch(C.PAIRING_ALPHABET, /[ILOU]/);
  });
});

describe("POST copilot-pair", () => {
  it("bon code : la session de l'extension, à son compte — la clé de service ne sort jamais", async () => {
    const sb = supabase();
    const res = await handlePair(ask({ code: "k7qf-2m0w" }), sb.env);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("cache-control"), "no-store");
    const body = await res.json();
    assert.deepEqual(body, { access_token: sb.access, refresh_token: "rafraichissement-de-l-extension", expires_at: 1791500000, email: "ben@example.com" });
    assert.equal(JSON.stringify(body).includes(SERVICE), false);

    const [redeem, link, verify, bind] = sb.calls;
    assert.equal(sb.calls.length, 4);
    // La base ne reçoit que le début du code et l'EMPREINTE de sa partie secrète.
    assert.deepEqual([redeem.url, redeem.method, redeem.body], ["/rest/v1/rpc/copilot_pairing_redeem", "POST", { p_selector: "K7Q", p_verifier_hash: sha("F2M0W") }]);
    assert.deepEqual([redeem.headers.apikey, redeem.headers.authorization], [SERVICE, `Bearer ${SERVICE}`]);
    // Un lien de connexion généré SANS e-mail envoyé, pour le compte du code, aussitôt vérifié.
    assert.deepEqual([link.url, link.method, link.body, link.headers.authorization], ["/auth/v1/admin/generate_link", "POST", { type: "magiclink", email: "ben@example.com" }, `Bearer ${SERVICE}`]);
    assert.deepEqual([verify.url, verify.method, verify.body, verify.headers.apikey], ["/auth/v1/verify", "POST", { type: "magiclink", token_hash: "empreinte-du-lien" }, ANON]);
    assert.notEqual(verify.headers.authorization, `Bearer ${SERVICE}`);
    // La session est rattachée au code : c'est ce qui la rend déconnectable depuis l'app.
    assert.deepEqual([bind.url, bind.body, bind.headers.authorization], ["/rest/v1/rpc/copilot_pairing_bind", { p_pairing_id: PAIRING, p_session_id: SESSION }, `Bearer ${SERVICE}`]);
  });

  it("code inconnu, faux, usé, expiré ou trop essayé : un seul refus, et rien n'est créé", async () => {
    const sb = supabase({ redeem: () => new Response("[]", { status: 200 }) });
    const res = await handlePair(ask({ code: "K7QF-2M0W" }), sb.env);
    assert.deepEqual([res.status, await res.json()], [401, REFUSED]);
    assert.deepEqual(sb.calls.map((c) => c.url), ["/rest/v1/rpc/copilot_pairing_redeem"]);
  });

  it("code mal formé : refusé sans rien demander à la base", async () => {
    for (const body of [{ code: "K7QF" }, { code: 12345678 }, {}, { code: "K7QF-2M0W-EXTRA" }, "pas du json", "[]"]) {
      const sb = supabase();
      const res = await handlePair(ask(body), sb.env);
      assert.deepEqual([res.status, await res.json(), sb.calls.length], [401, REFUSED, 0], JSON.stringify(body));
    }
  });

  it("autre méthode, ou corps démesuré : refusé d'emblée", async () => {
    const sb = supabase();
    assert.equal((await handlePair(new Request("https://x/functions/v1/copilot-pair", { method: "GET" }), sb.env)).status, 405);
    assert.equal((await handlePair(ask({ code: "K7QF-2M0W", pad: "x".repeat(5000) }), sb.env)).status, 413);
    assert.equal(sb.calls.length, 0);
  });

  it("la base ne répond pas : rien n'est tenté, l'extension réessaiera avec le même code", async () => {
    for (const redeem of [() => new Response("{}", { status: 503 }), () => Promise.reject(new Error("réseau"))]) {
      const sb = supabase({ redeem });
      const res = await handlePair(ask({ code: "K7QF-2M0W" }), sb.env);
      assert.deepEqual([res.status, (await res.json()).error.code, sb.calls.length], [503, "server", 1]);
    }
  });

  it("l'auth ne rend pas de session : pas de jeton, et le code est dit perdu", async () => {
    const broken: Parameters<typeof supabase>[0][] = [
      { link: () => new Response("{}", { status: 500 }) },
      { link: () => new Response(JSON.stringify({ id: BEN }), { status: 200 }) },
      { verify: () => new Response(JSON.stringify({ error: "otp_expired" }), { status: 403 }) },
      { verify: () => new Response(JSON.stringify({ access_token: "pas-un-jeton", refresh_token: "r" }), { status: 200 }) },
    ];
    for (const over of broken) {
      const sb = supabase(over);
      const res = await handlePair(ask({ code: "K7QF-2M0W" }), sb.env);
      const body = await res.json();
      assert.deepEqual([res.status, body.error.code], [503, "server"]);
      assert.match(body.error.message, /nouveau code/);
      assert.equal(JSON.stringify(body).includes("access_token"), false);
    }
  });

  it("la session rendue n'est pas celle du compte du code : refusée, et fermée", async () => {
    const stranger = jwt({ sub: "a11ce000-0000-4000-8000-0000000a11ce", session_id: SESSION });
    const sb = supabase({ verify: () => new Response(JSON.stringify({ access_token: stranger, refresh_token: "r", expires_at: 1, user: { id: "a11ce000-0000-4000-8000-0000000a11ce" } }), { status: 200 }) });
    const res = await handlePair(ask({ code: "K7QF-2M0W" }), sb.env);
    assert.equal(res.status, 503);
    const logout = sb.calls.at(-1)!;
    assert.deepEqual([logout.url, logout.method, logout.headers.authorization], ["/auth/v1/logout?scope=local", "POST", `Bearer ${stranger}`]);
    assert.equal(sb.calls.some((c) => c.url.includes("copilot_pairing_bind")), false);
  });

  it("la session ne peut pas être rattachée au code : elle n'est pas rendue, elle est fermée", async () => {
    // La base est en panne — ou elle répond « faux » : le code a été révoqué pendant que la
    // session se créait (« Déconnecter » cliqué entre-temps). Une session sans appairage ne
    // serait pas déconnectable depuis l'app : elle ne sort pas d'ici.
    for (const bind of [() => new Response("{}", { status: 500 }), () => new Response("false", { status: 200 }), () => new Response(null, { status: 204 })]) {
      const sb = supabase({ bind });
      const res = await handlePair(ask({ code: "K7QF-2M0W" }), sb.env);
      assert.equal(res.status, 503);
      assert.equal(JSON.stringify(await res.json()).includes("rafraichissement"), false);
      assert.equal(sb.calls.at(-1)!.url, "/auth/v1/logout?scope=local");
    }
  });

  it("ni le code, ni l'adresse, ni un jeton, ni la clé ne vont au journal — même quand tout casse", async () => {
    for (const over of [{}, { redeem: () => new Response("[]", { status: 200 }) }, { link: () => new Response("{}", { status: 500 }) }, { bind: () => new Response("{}", { status: 500 }) }, { redeem: () => Promise.reject(new Error("K7QF-2M0W ben@example.com")) }] as Parameters<typeof supabase>[0][]) {
      const sb = supabase(over);
      await handlePair(ask({ code: "K7QF-2M0W" }), sb.env);
    }
    const all = logged.join("\n");
    for (const secret of ["K7QF", "2M0W", "F2M0W", "ben@example.com", SERVICE, "rafraichissement", "empreinte-du-lien", sha("F2M0W")]) assert.equal(all.includes(secret), false, secret);
    assert.ok(logged.length > 0);
  });
});
