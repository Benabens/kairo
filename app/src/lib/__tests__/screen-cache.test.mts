/** Le cache des écrans (chantier fluidité, tour 2) : quelles requêtes sont des écritures du compte,
 * et l'appui sur l'état interne du routeur de Next qui sert à le vider. `npm test`. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, it } from "node:test";

const { isAccountWrite } = await import("../account-write");
const require = createRequire(import.meta.url);

const ORIGIN = "https://app.kairocareer.app";
const SUPABASE = "https://abc.supabase.co";
const write = (input: string | Request, init?: RequestInit) => isAccountWrite(input, init, ORIGIN, SUPABASE);

describe("isAccountWrite", () => {
  it("une action serveur (POST marqué Next-Action), quelle que soit la casse de l'en-tête", () => {
    assert.equal(write("/inbox", { method: "POST", headers: { "Next-Action": "7f00" } }), true);
    assert.equal(write(`${ORIGIN}/pipeline`, { method: "POST", headers: { "next-action": "7f00" } }), true);
    assert.equal(write(new Request(`${ORIGIN}/`, { method: "POST", headers: { "Next-Action": "7f00" } })), true);
  });
  it("une route /api/* qui écrit", () => {
    assert.equal(write("/api/capture", { method: "POST" }), true);
    assert.equal(write("/api/cv/upload", { method: "DELETE" }), true);
  });
  it("une écriture Supabase du navigateur (table, rpc, stockage)", () => {
    assert.equal(write(`${SUPABASE}/rest/v1/offer?id=eq.1`, { method: "PATCH" }), true);
    assert.equal(write(`${SUPABASE}/rest/v1/rpc/kairo_x`, { method: "POST" }), true);
    assert.equal(write(`${SUPABASE}/storage/v1/object/captures/a.png`, { method: "POST" }), true);
  });
  it("jamais une lecture, la session, l'audience ou un autre site", () => {
    assert.equal(write("/inbox"), false);
    assert.equal(write("/inbox?_rsc=1x2y"), false);
    assert.equal(write("/lecture/agenda", { method: "POST" }), false);
    assert.equal(write("/_vercel/insights/view", { method: "POST" }), false);
    assert.equal(write("/api/health", { method: "GET" }), false);
    assert.equal(write("/api/client-error", { method: "POST" }), false);
    assert.equal(write(`${SUPABASE}/rest/v1/offer?select=*`), false);
    assert.equal(write(`${SUPABASE}/auth/v1/token?grant_type=refresh_token`, { method: "POST" }), false);
    assert.equal(write("https://o1.ingest.sentry.io/api/1/envelope/", { method: "POST" }), false);
  });
});

describe("routeur de Next : ce que screen-cache.ts suppose", () => {
  // Si une mise à jour de Next retire ces appuis, le cache ne se vide plus qu'en relisant la page
  // (repli `router.refresh()`) : revoir lib/screen-cache.ts avant de monter de version.
  it("l'état du routeur (avec `prefetchCache`) et le routeur public sont exposés", () => {
    // Le module ne se charge que dans le bundle de Next : on lit ce qu'il exporte.
    const source = readFileSync(require.resolve("next/dist/client/components/app-router-instance.js"), "utf8");
    assert.match(source, /getCurrentAppRouterState: function/);
    assert.match(source, /publicAppRouterInstance: function/);
    const types = readFileSync(require.resolve("next/dist/client/components/router-reducer/router-reducer-types.d.ts"), "utf8");
    assert.match(types, /prefetchCache: Map<string, PrefetchCacheEntry>/);
    // Préchargement complet à l'approche d'un lien (components/shell/screen-cache.tsx).
    assert.match(types, /FULL = "full"/);
  });
  it("`useRouter()` rend le routeur public lui-même (navigations du code notées par screen-cache.ts)", () => {
    const source = readFileSync(require.resolve("next/dist/client/components/app-router.js"), "utf8");
    assert.match(source, /AppRouterContext\.Provider, \{\s*value: _approuterinstance\.publicAppRouterInstance/);
  });
  it("le cache des écrans est encore `prefetchCache` (pas le cache par segments)", () => {
    const { defaultConfig } = require("next/dist/server/config-shared");
    assert.equal(defaultConfig.experimental.clientSegmentCache, false);
  });
});
