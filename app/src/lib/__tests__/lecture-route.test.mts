/** `POST /lecture/<nom>` (chantier fluidité, 24/11/2026) — les refus, avant toute lecture : autre
 * origine, nom hors de la liste fermée (y compris les noms hérités d'un objet), corps trop gros,
 * arguments qui ne sont pas un tableau ; et le paywall la traite comme une action (402, jamais une
 * redirection). Les lectures elles-mêmes sont celles des actions, testées avec elles. `npm test`. */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { describe, it } from "node:test";

// `server-only` : marqueur du bundler de Next, neutralisé hors de lui (voir copilot-routes.test.mts).
const require = createRequire(import.meta.url);
const marker = require.resolve("server-only");
require.cache[marker] = { id: marker, filename: marker, loaded: true, exports: {} } as unknown as NodeJS.Module;

const { POST } = await import("../../app/lecture/[nom]/route");
const { isReadName } = await import("../read-registry");
const { paywallVerdict } = await import("../paywall");

const HOST = "app.kairocareer.app";

function call(nom: string, init: { origin?: string | null; body?: string; length?: string } = {}) {
  const headers = new Headers({ host: HOST, "content-type": "application/json" });
  const origin = init.origin === undefined ? `https://${HOST}` : init.origin;
  if (origin) headers.set("origin", origin);
  if (init.length) headers.set("content-length", init.length);
  const request = new Request(`https://${HOST}/lecture/${nom}`, { method: "POST", headers, body: init.body ?? "[]" });
  return POST(request, { params: Promise.resolve({ nom }) });
}

describe("POST /lecture/<nom>", () => {
  it("refuse une autre origine, ou pas d'origine du tout (403)", async () => {
    assert.equal((await call("cv", { origin: "https://evil.example" })).status, 403);
    assert.equal((await call("cv", { origin: null })).status, 403);
    assert.equal((await call("cv", { origin: "pas une adresse" })).status, 403);
  });

  it("ne connaît que la liste fermée : nom inconnu ou hérité d'un objet → 404", async () => {
    for (const nom of ["inconnu", "__proto__", "constructor", "toString", "hasOwnProperty"]) {
      assert.equal(isReadName(nom), false, nom);
      assert.equal((await call(nom)).status, 404, nom);
    }
    assert.equal(isReadName("cv"), true);
  });

  it("refuse un corps trop gros (413), annoncé ou réel", async () => {
    assert.equal((await call("cv", { length: "999999" })).status, 413);
    assert.equal((await call("cv", { body: JSON.stringify(["é".repeat(9000)]) })).status, 413);
  });

  it("veut un tableau JSON d'arguments (400)", async () => {
    assert.equal((await call("cv", { body: "{" })).status, 400);
    assert.equal((await call("cv", { body: '{"a":1}' })).status, 400);
    assert.equal((await call("cv", { body: '"x"' })).status, 400);
  });

  it("le paywall la traite comme une action : refus (402), pas de redirection", () => {
    assert.equal(paywallVerdict({ path: "/lecture/cv", method: "POST", hasAccess: false }), "refuse");
    assert.equal(paywallVerdict({ path: "/lecture/cv", method: "POST", hasAccess: true }), "pass");
  });
});
