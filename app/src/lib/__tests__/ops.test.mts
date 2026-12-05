/**
 * Exploitation — redirection des anciennes adresses, limites d'abus, journal structuré, mesure d'audience.
 * Sans réseau ni base. Lancer : `npm test`.
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { describe, it } from "node:test";

const { canonicalRedirect, legacyHosts } = await import("../canonical-host");
const { rateLimit, retryDelayLabel, tooManyRequests } = await import("../rate-limit");
const { logLine, errorSummary } = await import("../log");

const SITE = "https://app.kairocareer.app";
const LEGACY = legacyHosts("kairo-career.vercel.app, App-Liart-One-13.vercel.app ,");
const nav = (over: Partial<Parameters<typeof canonicalRedirect>[0]> = {}) =>
  canonicalRedirect({
    host: "kairo-career.vercel.app",
    method: "GET",
    pathname: "/inbox",
    search: "?tri=score",
    siteUrl: SITE,
    legacy: LEGACY,
    ...over,
  });

describe("anciennes adresses → adresse principale", () => {
  it("garde le chemin et la recherche", () => {
    assert.equal(nav(), "https://app.kairocareer.app/inbox?tri=score");
    assert.equal(nav({ host: "APP-LIART-ONE-13.vercel.app", pathname: "/", search: "" }), "https://app.kairocareer.app/");
  });
  it("laisse l'adresse principale, les previews et localhost tranquilles", () => {
    assert.equal(nav({ host: "app.kairocareer.app" }), null);
    assert.equal(nav({ host: "kairocareer.app" }), null); // la landing : jamais redirigée par l'app
    assert.equal(nav({ host: "app-abc123-benabens.vercel.app" }), null);
    assert.equal(nav({ host: "localhost:3005" }), null);
    assert.equal(nav({ host: null }), null);
  });
  it("ne redirige ni un webhook, ni un retour de connexion, ni une écriture", () => {
    assert.equal(nav({ pathname: "/api/billing/webhook", method: "POST" }), null);
    assert.equal(nav({ pathname: "/api/scan" }), null);
    assert.equal(nav({ pathname: "/auth/confirm", search: "?token_hash=x" }), null);
    assert.equal(nav({ method: "POST" }), null);
    assert.equal(nav({ pathname: "/authentique" }), "https://app.kairocareer.app/authentique?tri=score");
  });
  it("ne boucle pas et ne rétrograde pas en http", () => {
    assert.equal(nav({ siteUrl: "https://kairo-career.vercel.app" }), null);
    assert.equal(nav({ siteUrl: "http://app.kairocareer.app" }), null);
    assert.equal(nav({ siteUrl: "pas une url" }), null);
    assert.equal(nav({ legacy: legacyHosts(undefined) }), null);
  });
});

const client = (result: unknown) => ({ rpc: async () => result }) as never;

describe("limites d'abus", () => {
  it("laisse passer sous le plafond", async () => {
    const d = await rateLimit(client({ data: [{ allowed: true, remaining: 3, retry_after_seconds: 0 }], error: null }), "capture");
    assert.deepEqual(d, { allowed: true, retryAfter: 0 });
  });
  it("refuse au-delà et dit quand réessayer", async () => {
    const d = await rateLimit(client({ data: [{ allowed: false, remaining: 0, retry_after_seconds: 754 }], error: null }), "capture");
    assert.deepEqual(d, { allowed: false, retryAfter: 754 });
    const res = tooManyRequests(d.retryAfter);
    assert.equal(res.status, 429);
    assert.equal(res.headers.get("Retry-After"), "754");
    assert.match(((await res.json()) as { error: string }).error, /13 min/);
  });
  it("laisse passer si le compteur est en panne ou absent (migration non appliquée)", async () => {
    for (const broken of [{ data: null, error: { message: "PGRST202 function not found" } }, { data: [], error: null }, { data: [{}], error: null }]) {
      assert.deepEqual(await rateLimit(client(broken), "scan"), { allowed: true, retryAfter: 0 });
    }
    const throwing = { rpc: async () => { throw new Error("réseau"); } } as never;
    assert.deepEqual(await rateLimit(throwing, "scan"), { allowed: true, retryAfter: 0 });
  });
  it("formule le délai", () => {
    assert.deepEqual([0, 40, 60, 61, 3599, 3600, 7000].map(retryDelayLabel), ["1 s", "40 s", "1 min", "2 min", "60 min", "1 h", "2 h"]);
  });
});

describe("journal structuré", () => {
  it("écrit une ligne JSON, sans champ indéfini ni écrasement des champs réservés", () => {
    const line = JSON.parse(logLine("warn", "rate_limit.blocked", { scope: "capture", absent: undefined, level: "info" }, new Date("2026-10-06T00:00:00Z")));
    assert.deepEqual(line, { ts: "2026-10-06T00:00:00.000Z", level: "warn", event: "rate_limit.blocked", scope: "capture" });
  });
  it("borne les valeurs longues et résume une erreur sans sa pile", () => {
    const line = JSON.parse(logLine("error", "x", { detail: "a".repeat(1000) }));
    assert.equal(line.detail.length, 301);
    assert.equal(errorSummary(new TypeError("cassé")), "TypeError: cassé");
    assert.equal(errorSummary(undefined), "erreur inconnue");
  });
});

const { normalizeClientError } = await import("../client-error");
const { scrubEvent, sentryOptions } = await import("../error-tracking");

describe("suivi des erreurs", () => {
  it("normalise un rapport d'écran : chaînes bornées, page sans paramètres", () => {
    assert.deepEqual(
      normalizeClientError({ name: "TypeError", message: " x is undefined ", path: "/inbox?tri=score#a", digest: "123", autre: { dossier: 1 } }),
      { name: "TypeError", message: "x is undefined", path: "/inbox", digest: "123" },
    );
    assert.equal(normalizeClientError({ message: "m".repeat(5000), path: "javascript:alert(1)" })?.message.length, 300);
    assert.equal(normalizeClientError({ message: "m", path: "https://ailleurs.example/x" })?.path, "/");
    for (const bad of [null, "texte", 3, {}, { message: "   " }]) assert.equal(normalizeClientError(bad), null);
  });
  it("retire d'un événement tout ce qui peut être personnel", () => {
    const event = scrubEvent({
      type: undefined,
      request: { method: "POST", url: "https://kairocareer.app/auth/confirm?token_hash=secret#x", cookies: { "sb-a": "jeton" }, headers: { cookie: "sb-a=jeton" }, data: "{\"visa\":\"oui\"}", query_string: "token_hash=secret" },
      user: { id: "18142fb3", email: "quelquun@example.com", ip_address: "1.2.3.4" },
      extra: { dossier: { visa: "oui" } },
      server_name: "machine",
      breadcrumbs: [{ category: "fetch", message: "GET /api?email=a@b.c", data: { url: "x" }, timestamp: 1 }],
      // Posé par Sentry.captureRequestError : le chemin de la requête, paramètres compris.
      contexts: { nextjs: { request_path: "/capture?text=note%20secret%20sur%20un%20contact", router_path: "/capture", route_type: "render" } },
      transaction: "GET /auth/confirm?token_hash=secret",
    });
    assert.deepEqual(event.contexts?.nextjs, { request_path: "/capture", router_path: "/capture", route_type: "render" });
    assert.equal(event.transaction, "GET /auth/confirm");
    assert.deepEqual(event.request, { method: "POST", url: "https://kairocareer.app/auth/confirm" });
    assert.deepEqual(event.user, { id: "18142fb3" });
    assert.equal(event.extra, undefined);
    assert.equal(event.server_name, undefined);
    assert.deepEqual(event.breadcrumbs, [{ timestamp: 1, category: "fetch", level: undefined, type: undefined }]);
    assert.doesNotMatch(JSON.stringify(event), /secret|jeton|example\.com|1\.2\.3\.4|visa/);
  });
  it("efface du message et de l'exception adresses, jetons et lignes de Postgres", () => {
    const event = scrubEvent({
      type: undefined,
      message: "échec pour ada@example.org",
      exception: { values: [{ type: "Error", value: "Failing row contains (42, Ada Lovelace, CV). sb_secret_abcdefghijklmnop" }] },
    });
    assert.doesNotMatch(JSON.stringify(event), /ada@example|Lovelace|sb_secret_abc/);
    assert.match(event.message ?? "", /échec pour \[e-mail\]/);
  });
  it("reste inerte sans DSN, et hors production", () => {
    const options = sentryOptions();
    assert.equal(options.enabled, false);
    assert.equal(options.sendDefaultPii, false);
    assert.equal(options.tracesSampleRate, 0);
    assert.equal(options.attachStacktrace, false, "le titre d'une alerte doit être son message");
  });
});

const { INSIGHTS, scrubPageview } = await import("../analytics");
const { config: middlewareConfig } = await import("../../middleware");
const SRC = new URL("../../", import.meta.url);
const readSource = (path: string) => readFileSync(new URL(path, SRC), "utf8");

describe("mesure d'audience", () => {
  it("envoie la page sans ses paramètres ni son ancre", () => {
    // Le partage vers la Capture (share_target de manifest.ts) met le texte partagé dans l'adresse.
    const shared = scrubPageview({ type: "pageview", url: "https://app.kairocareer.app/capture?text=note%20secret%20sur%20un%20contact&title=x#fin" });
    assert.deepEqual(shared, { type: "pageview", url: "https://app.kairocareer.app/capture" });
    assert.equal(scrubPageview({ type: "pageview", url: "https://app.kairocareer.app/login?error=session" }).url, "https://app.kairocareer.app/login");
    assert.equal(scrubPageview({ type: "pageview", url: "https://app.kairocareer.app/reseau" }).url, "https://app.kairocareer.app/reseau");
  });
  it("est posée une seule fois, dans le layout racine, avec ce filtre et un chemin fixe", () => {
    const layout = readSource("app/layout.tsx");
    assert.match(layout, /import \{ Analytics \} from "@\/components\/analytics";/);
    assert.equal(layout.match(/<Analytics \/>/g)?.length, 1);
    const users = readdirSync(SRC, { recursive: true, encoding: "utf8" })
      .filter((f) => /\.tsx?$/.test(f) && !f.includes("__tests__") && readSource(f).includes("@vercel/analytics"));
    assert.deepEqual(users.sort(), ["components/analytics.tsx", "lib/analytics.ts"]);
    const component = readSource("components/analytics.tsx");
    assert.match(component, /scriptSrc=\{`\$\{INSIGHTS\}\/script\.js`\} viewEndpoint=\{`\$\{INSIGHTS\}\/view`\} beforeSend=\{scrubPageview\}/);
    assert.match(component, /NODE_ENV !== "production"\) return null/);
  });
  it("son script et ses envois échappent à la garde d'auth (un visiteur sans session n'est pas renvoyé vers /login)", () => {
    const guarded = (path: string) => middlewareConfig.matcher.some((m) => new RegExp(`^${m}$`).test(path));
    for (const path of [`${INSIGHTS}/script.js`, `${INSIGHTS}/view`]) assert.equal(guarded(path), false, path);
    for (const path of ["/login", "/legal/cookies", "/inbox", "/capture"]) assert.equal(guarded(path), true, path);
  });
});
