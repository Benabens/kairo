/**
 * Vue lecture seule, côté navigateur (lib/supabase.ts) : les lectures portent l'en-tête de la vue,
 * les écritures n'atteignent jamais le réseau. La garantie reste en base (migration 241).
 */
import { strict as assert } from "node:assert";
import { afterEach, beforeEach, describe, it } from "node:test";

const { readOnlyAwareFetch } = await import("../supabase");
const { READ_ONLY_MESSAGE, VIEW_AS_HEADER } = await import("../view-as-core");

const LEA = "0b9c1f6e-6a57-4c1e-9a0e-2f1d3c4b5a69";
const REST = "https://x.supabase.co/rest/v1";
let sent: { url: string; method: string; view: string | null }[] = [];
const realFetch = globalThis.fetch;
const g = globalThis as unknown as { document?: { documentElement: { dataset: Record<string, string> } } };

beforeEach(() => {
  sent = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    sent.push({ url, method: (init?.method ?? "GET").toUpperCase(), view: new Headers(init?.headers).get(VIEW_AS_HEADER) });
    return new Response("[]");
  }) as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch;
  delete g.document;
});

describe("client du navigateur pendant la vue", () => {
  it("hors vue : rien ne change", async () => {
    g.document = { documentElement: { dataset: {} } };
    await readOnlyAwareFetch(`${REST}/profile`, { method: "PATCH" });
    assert.deepEqual(sent, [{ url: `${REST}/profile`, method: "PATCH", view: null }]);
  });

  it("pendant la vue : lectures et fonctions avec l'en-tête du compte visé", async () => {
    g.document = { documentElement: { dataset: { kairoReadOnly: "1", kairoViewAs: LEA } } };
    await readOnlyAwareFetch(`${REST}/application?select=*`);
    await readOnlyAwareFetch(`${REST}/rpc/inbox_view`, { method: "POST", body: "{}" });
    assert.deepEqual(sent.map((s) => [s.method, s.view]), [["GET", LEA], ["POST", LEA]]);
  });

  it("pendant la vue : aucune écriture ne part (table, Storage), la session se renouvelle", async () => {
    g.document = { documentElement: { dataset: { kairoReadOnly: "1", kairoViewAs: LEA } } };
    for (const [url, method] of [[`${REST}/profile`, "PATCH"], [`${REST}/application`, "POST"], ["https://x.supabase.co/storage/v1/object/documents/a.pdf", "POST"]]) {
      await assert.rejects(readOnlyAwareFetch(url, { method }), new RegExp(READ_ONLY_MESSAGE));
    }
    assert.equal(sent.length, 0);
    await readOnlyAwareFetch("https://x.supabase.co/auth/v1/token?grant_type=refresh_token", { method: "POST" });
    assert.equal(sent.length, 1);
    assert.equal(sent[0].view, null);
  });
});
