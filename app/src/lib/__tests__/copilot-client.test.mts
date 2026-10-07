/**
 * « Ouvrir dans le copilote » côté site : créer le lot (route Bearer), puis prévenir
 * l'extension — à qui le site ne peut dire qu'une chose : « ce lot existe ».
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

const { openInCopilot } = await import("../copilot-client");

const BATCH = "33333333-3333-4333-8333-333333333333";
type Sent = { id: string; message: unknown };

function deps(over: Partial<Parameters<typeof openInCopilot>[1]> = {}) {
  const requests: { url: string; init: RequestInit }[] = [];
  const sent: Sent[] = [];
  return {
    requests,
    sent,
    deps: {
      token: async () => "jeton-du-site",
      fetch: async (url: string, init: RequestInit) => {
        requests.push({ url, init });
        return new Response(JSON.stringify({ batchId: BATCH, runs: [{ id: "r1" }] }), { status: 201 });
      },
      send: async (id: string, message: unknown) => {
        sent.push({ id, message });
        return { ok: true, opened: 1 };
      },
      extensionId: "ext-id",
      ...over,
    },
  };
}

describe("ouvrir une candidature dans le copilote", () => {
  it("crée le lot avec le jeton de la session, puis dit à l'extension que ce lot existe — rien d'autre", async () => {
    const d = deps();
    const result = await openInCopilot("app-1", d.deps);
    assert.deepEqual(result, { ok: true, opened: 1 });
    assert.equal(d.requests[0].url, "/api/copilot/batches");
    assert.equal((d.requests[0].init.headers as Record<string, string>).Authorization, "Bearer jeton-du-site");
    assert.deepEqual(JSON.parse(String(d.requests[0].init.body)), { application_ids: ["app-1"] });
    // Le message ne porte ni jeton ni réponse : un identifiant de lot.
    assert.deepEqual(d.sent, [{ id: "ext-id", message: { type: "kairo:batch", batchId: BATCH } }]);
  });

  it("extension absente ou muette : le remplissage est créé, la personne sait quoi faire", async () => {
    const d = deps({ send: async () => null });
    const result = await openInCopilot("app-1", d.deps);
    assert.equal(result.ok, false);
    assert.match(result.ok ? "" : result.message, /extension Kairo/);
    assert.equal(d.requests.length, 1);
  });

  it("un remplissage déjà ouvert : dit en clair, l'extension n'est pas sollicitée", async () => {
    const d = deps({ fetch: async () => new Response(JSON.stringify({ error: { code: "already_running", message: "Un remplissage est déjà ouvert pour cette candidature." } }), { status: 409 }) });
    const result = await openInCopilot("app-1", d.deps);
    assert.deepEqual(result, { ok: false, message: "Un remplissage est déjà ouvert pour cette candidature. Reprends-le depuis le panneau du copilote." });
    assert.equal(d.sent.length, 0);
  });

  it("sans session : rien n'est demandé", async () => {
    const d = deps({ token: async () => null });
    const result = await openInCopilot("app-1", d.deps);
    assert.equal(result.ok, false);
    assert.equal(d.requests.length, 0);
  });
});
