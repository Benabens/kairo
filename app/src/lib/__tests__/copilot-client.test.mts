/**
 * « Ouvrir dans le copilote » côté site : créer le lot (route Bearer), puis prévenir
 * l'extension — à qui le site ne peut dire qu'une chose : « ce lot existe ».
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

const { openInCopilot, requestPairingCode, connectedExtensions, disconnectExtension, consentRules, setConsentRule } = await import("../copilot-client");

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

  it("un remplissage encore vivant pour cette candidature : il est repris, l'extension rouvre CE remplissage", async () => {
    const run = "44444444-4444-4444-8444-444444444444";
    const d = deps({ fetch: async () => new Response(JSON.stringify({ batchId: "b-1", resumed: true, runs: [{ id: run, state: "interrupted" }] }), { status: 200 }) });
    const result = await openInCopilot("app-1", d.deps);
    assert.deepEqual(result, { ok: true, opened: 1, resumed: true });
    assert.deepEqual(d.sent, [{ id: "ext-id", message: { type: "kairo:run", runId: run } }]);
  });

  it("une reprise que l'extension ne sait pas servir (version d'avant) : dit en clair, jamais « ouvert »", async () => {
    const d = deps({
      fetch: async () => new Response(JSON.stringify({ batchId: "b-1", resumed: true, runs: [{ id: "44444444-4444-4444-8444-444444444444" }] }), { status: 200 }),
      send: async () => null,
    });
    const result = await openInCopilot("app-1", d.deps);
    assert.equal(result.ok, false);
    assert.match(result.ok ? "" : result.message, /extension Kairo/);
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

describe("première ouverture du copilote par le propriétaire", () => {
  it("ses dix règles de cases viennent d'être posées : la fiche le sait, pour le lui dire", async () => {
    const d = deps({ fetch: async () => new Response(JSON.stringify({ batchId: BATCH, runs: [{ id: "r1" }], rulesSeeded: true }), { status: 201 }) });
    assert.deepEqual(await openInCopilot("app-1", d.deps), { ok: true, opened: 1, rulesSeeded: true });
    // Les fois suivantes : rien à annoncer.
    assert.deepEqual(await openInCopilot("app-1", deps().deps), { ok: true, opened: 1 });
  });
});

describe("extension pas encore connectée au compte", () => {
  it("« Ouvrir dans le copilote » le dit, et le signale pour proposer de la connecter", async () => {
    const d = deps({ send: async () => ({ ok: false, code: "unauthenticated" }) });
    const result = await openInCopilot("app-1", d.deps);
    assert.deepEqual(result, { ok: false, signedOut: true, message: "L'extension n'est pas encore connectée à ton compte. Connecte-la, puis rouvre la candidature dans le copilote." });
    // Le remplissage, lui, est créé : il attend dans le panneau.
    assert.equal(d.requests.length, 1);
  });
});

describe("connecter l'extension depuis Kairo", () => {
  const answering = (status: number, body: unknown) => {
    const requests: { url: string; init: RequestInit }[] = [];
    return { requests, deps: { token: async () => "jeton-du-site" as string | null, fetch: async (url: string, init: RequestInit) => { requests.push({ url, init }); return new Response(JSON.stringify(body), { status }); } } };
  };

  it("demande un code avec la session du site, et le rend tel quel", async () => {
    const d = answering(201, { code: "K7QF-2M0W", expiresAt: "2026-10-09T12:05:00.000Z" });
    assert.deepEqual(await requestPairingCode(d.deps), { ok: true, code: "K7QF-2M0W", expiresAt: "2026-10-09T12:05:00.000Z" });
    assert.deepEqual([d.requests[0].url, d.requests[0].init.method, (d.requests[0].init.headers as Record<string, string>).Authorization], ["/api/copilot/auth/pairing", "POST", "Bearer jeton-du-site"]);
  });

  it("refus, panne ou session du site perdue : un message, jamais un faux code", async () => {
    const quota = answering(429, { error: { code: "quota_exceeded", message: "Trop de codes demandés. Réessaie dans une heure." } });
    assert.deepEqual(await requestPairingCode(quota.deps), { ok: false, message: "Trop de codes demandés. Réessaie dans une heure." });
    assert.deepEqual(await requestPairingCode(answering(201, { code: 12 }).deps), { ok: false, message: "Le code n'a pas pu être créé. Réessaie dans un instant." });
    assert.deepEqual(await requestPairingCode({ ...answering(201, {}).deps, token: async () => null }), { ok: false, message: "Reconnecte-toi à Kairo, puis réessaie." });
    assert.deepEqual(await requestPairingCode({ token: async () => "jeton", fetch: async () => { throw new Error("réseau"); } }), { ok: false, message: "Kairo est injoignable. Vérifie ta connexion, puis réessaie." });
  });

  it("liste les extensions connectées ; null quand on ne sait pas (jamais « aucune » à tort)", async () => {
    const d = answering(200, { extensions: [{ id: "p1", connectedAt: "2026-10-09T12:01:00+00:00" }, { id: 3 }] });
    assert.deepEqual(await connectedExtensions(d.deps), [{ id: "p1", connectedAt: "2026-10-09T12:01:00+00:00" }]);
    assert.deepEqual([d.requests[0].url, d.requests[0].init.method], ["/api/copilot/auth/pairings", "GET"]);
    assert.equal(await connectedExtensions(answering(500, {}).deps), null);
    assert.equal(await connectedExtensions({ ...d.deps, token: async () => null }), null);
  });

  it("déconnecte une extension par son identifiant", async () => {
    const d = answering(200, { ok: true });
    assert.deepEqual(await disconnectExtension("0d0c0b0a-0000-4000-8000-000000000087", d.deps), { ok: true });
    assert.deepEqual([d.requests[0].url, d.requests[0].init.method], ["/api/copilot/auth/pairings/0d0c0b0a-0000-4000-8000-000000000087", "DELETE"]);
    const gone = answering(404, { error: { code: "not_found", message: "Extension introuvable." } });
    assert.deepEqual(await disconnectExtension("x/../y", gone.deps), { ok: false, message: "Extension introuvable." });
    assert.equal(gone.requests[0].url, "/api/copilot/auth/pairings/x%2F..%2Fy");
  });
});

describe("cases de consentement : lire et changer ses règles depuis Kairo", () => {
  const answering = (status: number, body: unknown) => {
    const requests: { url: string; init: RequestInit }[] = [];
    return { requests, deps: { token: async () => "jeton-du-site" as string | null, fetch: async (url: string, init: RequestInit) => { requests.push({ url, init }); return new Response(JSON.stringify(body), { status }); } } };
  };
  const TEN = ["truthfulness", "privacy_notice", "data_processing", "data_retention", "talent_pool", "marketing", "background_check", "criminal_record", "sanctions", "non_compete", "acknowledgment"];

  it("lit le choix de chaque type (les dix de la 083 et l'accusé de lecture), et si les règles viennent d'être posées", async () => {
    const choices = Object.fromEntries(TEN.map((t) => [t, "check"]));
    const d = answering(200, { choices, seeded: true });
    assert.deepEqual(await consentRules(d.deps), { ok: true, choices, seeded: true });
    assert.deepEqual([d.requests[0].url, d.requests[0].init.method, (d.requests[0].init.headers as Record<string, string>).Authorization], ["/api/copilot/attestations", "GET", "Bearer jeton-du-site"]);
  });

  it("une réponse incomplète ou étrangère n'est jamais lue comme un accord : ce qui manque vaut « me demander »", async () => {
    const d = answering(200, { choices: { truthfulness: "check", marketing: "toujours", inconnu: "check" }, seeded: "oui" });
    const got = await consentRules(d.deps);
    assert.equal(got.ok, true);
    if (got.ok) {
      assert.deepEqual(got.choices, { ...Object.fromEntries(TEN.map((t) => [t, "ask"])), truthfulness: "check" });
      assert.equal(got.seeded, false);
    }
    assert.deepEqual(await consentRules(answering(503, { error: { code: "server", message: "Pas encore disponibles." } }).deps), { ok: false, message: "Pas encore disponibles." });
    assert.deepEqual(await consentRules({ ...d.deps, token: async () => null }), { ok: false, message: "Reconnecte-toi à Kairo, puis réessaie." });
  });

  it("change un type : PUT sur ce type, avec ce choix", async () => {
    const d = answering(200, { ok: true });
    assert.deepEqual(await setConsentRule("marketing", "leave", d.deps), { ok: true });
    assert.deepEqual([d.requests[0].url, d.requests[0].init.method, JSON.parse(String(d.requests[0].init.body))], ["/api/copilot/attestations/marketing", "PUT", { choice: "leave" }]);
    const refused = answering(400, { error: { code: "invalid", message: "Ce réglage n'existe pas." } });
    assert.deepEqual(await setConsentRule("marketing", "ask", refused.deps), { ok: false, message: "Ce réglage n'existe pas." });
  });
});
