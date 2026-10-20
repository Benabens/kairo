/**
 * « Ouvrir dans le copilote » côté site : créer le lot (route Bearer), puis prévenir
 * l'extension — à qui le site ne peut dire qu'une chose : « ce lot existe ».
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

const { copilotReady, openInCopilot, openQueue, requestPairingCode, connectedExtensions, disconnectExtension, consentRules, setConsentRule, manualZipUrl, retainedAnswers, forgetRetainedAnswer } = await import("../copilot-client");

const BATCH = "33333333-3333-4333-8333-333333333333";
type Sent = { id: string; message: unknown };

function deps(over: Partial<Parameters<typeof openInCopilot>[1]> = {}) {
  const requests: { url: string; init: RequestInit }[] = [];
  const sent: Sent[] = [];
  /** Tout ce qui s'est passé, dans l'ordre : « ping », « POST », le type de chaque demande. */
  const order: string[] = [];
  const pings: { id: string; timeoutMs: number | undefined }[] = [];
  const base = {
      token: async () => "jeton-du-site",
      fetch: async (url: string, init: RequestInit) => {
        requests.push({ url, init });
        return new Response(JSON.stringify({ batchId: BATCH, runs: [{ id: "r1" }] }), { status: 201 });
      },
      send: async (id: string, message: unknown) => {
        sent.push({ id, message });
        return { ok: true, opened: 1 };
      },
      extensionIds: ["ext-id"],
      wait: async () => undefined,
      ...over,
  };
  return {
    requests,
    sent,
    order,
    pings,
    deps: {
      ...base,
      fetch: async (url: string, init: RequestInit) => (order.push("POST"), base.fetch(url, init)),
      // Le ping passe par le même canal que les demandes ; l'essai le range à part.
      send: async (id: string, message: unknown, timeoutMs?: number) => {
        const type = (message as { type: string }).type;
        order.push(type);
        if (type !== "kairo:ping") return base.send(id, message, timeoutMs);
        pings.push({ id, timeoutMs });
        return over.send ? over.send(id, message, timeoutMs) : { ok: true, version: "0.3.0" };
      },
    },
  };
}

describe("l'extension d'abord, le lot ensuite (test réel du 13/10 : un lot orphelin restait en base, après 4 s de silence)", () => {
  it("le ping part AVANT toute création de lot, avec un délai court ; la demande va à l'extension qui a répondu", async () => {
    const d = deps();
    assert.deepEqual(await openInCopilot("app-1", d.deps), { ok: true, opened: 1 });
    assert.deepEqual(d.order, ["kairo:ping", "POST", "kairo:batch"]);
    assert.equal(d.pings[0].timeoutMs! <= 1000, true);
  });

  it("aucune extension dans ce navigateur : AUCUN lot n'est créé, et le guide d'installation est proposé", async () => {
    const d = deps({ send: async () => null, present: () => false });
    const result = await openInCopilot("app-1", d.deps);
    assert.deepEqual(result, {
      ok: false,
      missing: true,
      message: "L'extension Kairo n'est pas installée dans ce navigateur. Installe-la, connecte-la à ton compte, puis clique à nouveau.",
      help: { label: "Guide d'installation", url: "/aide/extension" },
    });
    assert.equal(d.requests.length, 0);
  });

  it("publiée sur le Chrome Web Store : c'est sa fiche qui est proposée", async () => {
    const d = deps({ send: async () => null, present: () => false, installUrl: "https://chromewebstore.google.com/detail/kairo/abc" });
    const result = await openInCopilot("app-1", d.deps);
    assert.deepEqual(result.ok ? null : result.help, { label: "Installer l'extension", url: "https://chromewebstore.google.com/detail/kairo/abc" });
  });

  it("installée mais muette (son service worker ne répond pas) : aucun lot, et « recharge-la » — jamais « installe-la »", async () => {
    const d = deps({ send: async () => null, present: () => true });
    const result = await openInCopilot("app-1", d.deps);
    assert.deepEqual(result, {
      ok: false,
      reload: true,
      message: "L'extension Kairo est installée mais ne répond pas. Recharge-la, puis clique à nouveau.",
      help: { label: "Comment la recharger", url: "/aide/extension#recharger" },
    });
    assert.equal(d.requests.length, 0);
    // Un service worker endormi a droit à un second essai, plus patient, avant qu'on la dise muette.
    assert.equal(d.pings.length, 2);
    assert.equal(d.pings[1].timeoutMs! > d.pings[0].timeoutMs!, true);
  });

  it("elle répond au ping mais pas à la demande (version d'avant, erreur interne) : « recharge-la », jamais « absente »", async () => {
    const d = deps({ send: async (_id: string, message: unknown) => ((message as { type: string }).type === "kairo:ping" ? { ok: true } : null), present: () => true });
    const result = await openInCopilot("app-1", d.deps);
    assert.equal(!result.ok && result.reload, true);
    assert.equal(!result.ok && result.missing, undefined);
  });

  it("une extension qui dit ne pas connaître la demande : c'est sa version, on le dit", async () => {
    const d = deps({ send: async (_id: string, message: unknown) => ((message as { type: string }).type === "kairo:ping" ? { ok: true } : { ok: false, code: "unsupported" }) });
    const result = await openInCopilot("app-1", d.deps);
    assert.match(result.ok ? "" : result.message, /Mets à jour l'extension Kairo/);
  });

  it("une extension qui se dit, dès le ping, pas connectée à un compte : aucun lot, on propose de la connecter", async () => {
    const d = deps({ send: async () => ({ ok: true, version: "0.3.0", paired: false }) });
    const result = await openInCopilot("app-1", d.deps);
    assert.equal(!result.ok && result.signedOut, true);
    assert.equal(d.requests.length, 0);
  });
});

describe("offre pas encore suivie : l'extension est interrogée AVANT de créer la candidature (série du 13/10, point 15)", () => {
  it("sans extension : c'est dit tout de suite, et rien n'est demandé au serveur — la fiche ne met pas l'offre en Wishlist pour rien", async () => {
    const d = deps({ send: async () => null, present: () => false });
    const ready = await copilotReady(d.deps);
    assert.equal(!ready.ok && ready.missing, true);
    assert.match(ready.ok ? "" : ready.message, /n'est pas installée/);
    assert.equal(d.requests.length, 0);
  });

  it("extension là : elle est nommée, et l'ouverture qui suit ne la réinterroge pas", async () => {
    const d = deps();
    const ready = await copilotReady(d.deps);
    assert.deepEqual(ready, { ok: true, extensionId: "ext-id" });
    assert.deepEqual(await openInCopilot("app-1", d.deps, { fresh: true, extensionId: ready.ok ? ready.extensionId : undefined }), { ok: true, opened: 1 });
    // Un seul ping pour tout le geste : avant la candidature, pas une seconde fois avant le lot.
    assert.deepEqual(d.order, ["kairo:ping", "POST", "kairo:batch"]);
  });

  it("session du site perdue : dit avant tout, sans interroger l'extension", async () => {
    const d = deps({ token: async () => null });
    const ready = await copilotReady(d.deps);
    assert.deepEqual(ready, { ok: false, message: "Reconnecte-toi à Kairo, puis réessaie." });
    assert.equal(d.pings.length, 0);
  });
});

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

describe("entreprise en process, offre retirée (test réel du 17/10)", () => {
  it("la confirmation de la personne part avec la demande ; sans elle, rien n'est ajouté", async () => {
    const d = deps();
    await openInCopilot("app-1", d.deps, { confirmInProcess: true });
    assert.deepEqual(JSON.parse(String(d.requests[0].init.body)), { application_ids: ["app-1"], confirm_in_process: true });
  });

  it("le serveur voit un process en cours : la fiche le sait (pour poser la question), l'extension n'est pas sollicitée", async () => {
    const message = "Tu es déjà en process chez QRT (depuis le 12 oct.). Confirme pour préparer une nouvelle candidature.";
    const d = deps({ fetch: async () => new Response(JSON.stringify({ error: { code: "company_in_process", message } }), { status: 409 }) });
    assert.deepEqual(await openInCopilot("app-1", d.deps), { ok: false, inProcess: true, message });
    assert.equal(d.sent.length, 0);
  });

  it("trop tôt pour repostuler : la fiche le sait, puis rappelle avec la confirmation", async () => {
    const message = "Trop tôt pour repostuler chez Figma ? Son annonce dit : « … » Confirme pour préparer quand même.";
    const refused = deps({ fetch: async () => new Response(JSON.stringify({ error: { code: "reapply_too_early", message } }), { status: 409 }) });
    assert.deepEqual(await openInCopilot("app-1", refused.deps), { ok: false, reapply: true, message });
    assert.equal(refused.sent.length, 0);
    const d = deps();
    await openInCopilot("app-1", d.deps, { confirmInProcess: true, confirmReapply: true });
    assert.deepEqual(JSON.parse(String(d.requests[0].init.body)), { application_ids: ["app-1"], confirm_in_process: true, confirm_reapply: true });
  });

  it("une offre retirée : le message du serveur, tel quel", async () => {
    const message = "Pinely · offre retirée : l'annonce n'est plus en ligne (vu le 17 oct.). Rien n'a été préparé.";
    const d = deps({ fetch: async () => new Response(JSON.stringify({ error: { code: "offer_expired", message } }), { status: 409 }) });
    assert.deepEqual(await openInCopilot("app-1", d.deps), { ok: false, message });
  });
});

describe("offre dont Kairo ne connaît pas la plateforme (mode générique)", () => {
  it("le remplissage n'a pas d'annonce reconnue : la fiche le sait, pour dire quoi faire dans l'onglet", async () => {
    const d = deps({ fetch: async () => new Response(JSON.stringify({ batchId: BATCH, runs: [{ id: "r1", jobRef: null }] }), { status: 201 }) });
    assert.deepEqual(await openInCopilot("app-1", d.deps), { ok: true, opened: 1, generic: true });
    const known = deps({ fetch: async () => new Response(JSON.stringify({ batchId: BATCH, runs: [{ id: "r1", jobRef: "pinterest/7001" }] }), { status: 201 }) });
    assert.deepEqual(await openInCopilot("app-1", known.deps), { ok: true, opened: 1 });
  });
});

describe("l'extension du Web Store et celle chargée à la main n'ont pas le même identifiant", () => {
  it("celle qui est installée répond : tous les identifiants connus sont essayés, la demande va à celle qui a répondu", async () => {
    const asked: string[] = [];
    const d = deps({
      extensionIds: ["id-du-store", "id-non-empaquete", "absente"],
      send: async (id: string) => {
        asked.push(id);
        return id === "id-non-empaquete" ? { ok: true, opened: 1 } : null;
      },
    });
    assert.deepEqual(await openInCopilot("app-1", d.deps), { ok: true, opened: 1 });
    // Le ping cherche qui est là (toutes, point 29) ; la demande ne va qu'à celle qui a répondu.
    assert.deepEqual(asked, ["id-du-store", "id-non-empaquete", "absente", "id-non-empaquete"]);
    // Le lot n'est créé qu'une fois, quel que soit le nombre d'identifiants essayés.
    assert.equal(d.requests.length, 1);
  });

  it("aucune ne répond : chaque identifiant connu a été essayé avant de la dire absente", async () => {
    const d = deps({ extensionIds: ["a", "b"], send: async () => null });
    const result = await openInCopilot("app-1", d.deps);
    assert.equal(!result.ok && result.missing, true);
    assert.deepEqual(d.pings.map((p) => p.id), ["a", "b"]);
  });

  it("deux extensions qui répondent sans dire si elles sont connectées : la première ; son refus de compte se dit", async () => {
    const asked: string[] = [];
    const d = deps({
      extensionIds: ["a", "b"],
      send: async (id: string) => {
        asked.push(id);
        return { ok: false, code: "unauthenticated" };
      },
    });
    const result = await openInCopilot("app-1", d.deps);
    assert.equal(!result.ok && result.signedOut, true);
    // Les deux pings, puis la demande : à « a », jamais à « b ».
    assert.deepEqual(asked, ["a", "b", "a"]);
  });
});

describe("deux extensions dans le même navigateur (test réel du 17/10, point 29)", () => {
  const two = (replies: Record<string, unknown>) => {
    const asked: string[] = [];
    const d = deps({
      extensionIds: ["store", "unpacked"],
      send: async (id: string, message: unknown) => {
        asked.push(`${(message as { type: string }).type}@${id}`);
        return (message as { type: string }).type === "kairo:ping" ? (replies[id] as never) : { ok: true, opened: 1 };
      },
    });
    return { d, asked };
  };

  it("celle qui est connectée au compte passe devant celle du Web Store qui ne l'est pas", async () => {
    const { d, asked } = two({ store: { ok: true, version: "0.3.0", paired: false }, unpacked: { ok: true, version: "0.4.1", paired: true } });
    assert.deepEqual(await openInCopilot("app-1", d.deps), { ok: true, opened: 1 });
    assert.deepEqual(asked, ["kairo:ping@store", "kairo:ping@unpacked", "kairo:batch@unpacked"]);
  });

  it("toutes deux connectées : la plus récente", async () => {
    const { d, asked } = two({ store: { ok: true, version: "0.4.9", paired: true }, unpacked: { ok: true, version: "0.4.10", paired: true } });
    await openInCopilot("app-1", d.deps);
    assert.equal(asked.at(-1), "kairo:batch@unpacked");
  });

  it("la connectée dormait : seule l'autre répond au premier tour — un second tour, plus patient, la trouve", async () => {
    const asked: string[] = [];
    const d = deps({
      extensionIds: ["store", "unpacked"],
      present: () => true,
      send: async (id: string, message: unknown, timeoutMs?: number) => {
        const type = (message as { type: string }).type;
        asked.push(`${type}@${id}`);
        if (type !== "kairo:ping") return { ok: true, opened: 1 };
        if (id === "store") return { ok: true, version: "0.3.0", paired: false };
        return (timeoutMs ?? 0) > 1000 ? { ok: true, version: "0.4.1", paired: true } : null;
      },
    });
    assert.deepEqual(await openInCopilot("app-1", d.deps), { ok: true, opened: 1 });
    assert.equal(asked.at(-1), "kairo:batch@unpacked");
  });

  it("aucune connectée : on propose de la connecter, sans rien créer", async () => {
    const { d } = two({ store: { ok: true, version: "0.3.0", paired: false }, unpacked: { ok: true, version: "0.4.1", paired: false } });
    const result = await openInCopilot("app-1", d.deps);
    assert.equal(!result.ok && result.signedOut, true);
    assert.equal(d.requests.length, 0);
  });
});

describe("« Candidater avec le copilote » sur une offre pas encore suivie", () => {
  const notYet = () => new Response(JSON.stringify({ error: { code: "not_found", message: "Candidature introuvable." } }), { status: 404 });
  const created = () => new Response(JSON.stringify({ batchId: BATCH, runs: [{ id: "r1" }] }), { status: 201 });

  it("la candidature vient d'être créée et n'est pas encore en base : le lot est redemandé, sans rien montrer", async () => {
    const answers = [notYet(), notYet(), created()];
    const waits: number[] = [];
    const d = deps({ fetch: async () => answers.shift()!, wait: async (ms: number) => void waits.push(ms) });
    assert.deepEqual(await openInCopilot("app-1", d.deps, { fresh: true }), { ok: true, opened: 1 });
    assert.equal(waits.length, 2);
  });

  it("elle n'arrive jamais : dit en clair, après un nombre borné d'essais", async () => {
    let calls = 0;
    const d = deps({ fetch: async () => (calls++, notYet()) });
    const result = await openInCopilot("app-1", d.deps, { fresh: true });
    assert.deepEqual([result.ok, calls], [false, 4]);
    assert.equal(d.sent.length, 0);
  });

  it("une candidature qui existait déjà : « introuvable » n'est pas redemandé", async () => {
    let calls = 0;
    const d = deps({ fetch: async () => (calls++, notYet()) });
    assert.equal((await openInCopilot("app-1", d.deps)).ok, false);
    assert.equal(calls, 1);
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

describe("réponses retenues : les lire et en oublier une depuis Kairo (décision du 13/10)", () => {
  const answering = (status: number, body: unknown) => {
    const requests: { url: string; init: RequestInit }[] = [];
    return { requests, deps: { token: async () => "jeton-du-site" as string | null, fetch: async (url: string, init: RequestInit) => { requests.push({ url, init }); return new Response(JSON.stringify(body), { status }); } } };
  };

  it("lit ses réponses : la question, la réponse en un texte, l'employeur si elle lui est propre", async () => {
    const d = answering(200, {
      available: true,
      answers: [
        { scope: "Hudson River Trading", question: "when did you first hear about hrt", label: "When did you first hear about HRT?", value: "University Program", updatedAt: "2026-10-13T12:00:00+00:00" },
        { scope: "", question: "languages", label: "Languages", value: ["French", "English"], updatedAt: "2026-10-13T11:00:00+00:00" },
        { scope: "", question: "illisible", label: "Illisible", value: { a: 1 } },
        "n'importe quoi",
      ],
    });
    assert.deepEqual(await retainedAnswers(d.deps), {
      ok: true,
      available: true,
      answers: [
        { scope: "Hudson River Trading", question: "when did you first hear about hrt", label: "When did you first hear about HRT?", value: "University Program" },
        { scope: "", question: "languages", label: "Languages", value: "French, English" },
      ],
    });
    assert.deepEqual([d.requests[0].url, d.requests[0].init.method], ["/api/copilot/answers", "GET"]);
    // Serveur sans la migration 116 : rien à montrer, et l'écran le sait.
    assert.deepEqual(await retainedAnswers(answering(200, { available: false, answers: [] }).deps), { ok: true, available: false, answers: [] });
    assert.deepEqual(await retainedAnswers({ ...d.deps, token: async () => null }), { ok: false, message: "Reconnecte-toi à Kairo, puis réessaie." });
  });

  it("oublie une réponse : DELETE avec sa clé (employeur, question)", async () => {
    const d = answering(200, { ok: true });
    assert.deepEqual(await forgetRetainedAnswer({ scope: "Hudson River Trading", question: "when did you first hear about hrt" }, d.deps), { ok: true });
    assert.deepEqual([d.requests[0].url, d.requests[0].init.method, JSON.parse(String(d.requests[0].init.body))], ["/api/copilot/answers", "DELETE", { scope: "Hudson River Trading", question: "when did you first hear about hrt" }]);
    const refused = answering(400, { error: { code: "invalid", message: "Cette réponse n'existe pas." } });
    assert.deepEqual(await forgetRetainedAnswer({ scope: "", question: "" }, refused.deps), { ok: false, message: "Cette réponse n'existe pas." });
  });
});

describe("enchaîner la file « À envoyer »", () => {
  const queueDeps = (over: Partial<Parameters<typeof openQueue>[1]> = {}) =>
    deps({ send: async (id: string, message: unknown) => ((message as { type: string }).type === "kairo:queue" ? { ok: true, opened: 1, queued: 3 } : { ok: true }), ...over } as never);

  it("un seul lot pour toute la file, dans l'ordre donné ; l'extension n'apprend qu'une chose : enchaîne ce lot", async () => {
    const d = queueDeps();
    const sent: Sent[] = [];
    const result = await openQueue(["app-1", "app-2", "app-3"], {
      ...d.deps,
      send: async (id, message) => ((message as { type: string }).type === "kairo:ping" ? { ok: true } : (sent.push({ id, message }), { ok: true, opened: 1, queued: 3 })),
    });
    assert.deepEqual(result, { ok: true, queued: 3 });
    assert.equal(d.requests.length, 1);
    assert.deepEqual(JSON.parse(String(d.requests[0].init.body)), { application_ids: ["app-1", "app-2", "app-3"], label: "À envoyer" });
    assert.deepEqual(sent, [{ id: "ext-id", message: { type: "kairo:queue", batchId: BATCH } }]);
  });

  it("une file d'une seule candidature s'ouvre comme depuis sa fiche (un remplissage vivant est repris)", async () => {
    const d = deps();
    const result = await openQueue(["app-1"], d.deps);
    assert.deepEqual(result, { ok: true, queued: 1 });
    assert.deepEqual(JSON.parse(String(d.requests[0].init.body)), { application_ids: ["app-1"] });
    assert.deepEqual(d.sent, [{ id: "ext-id", message: { type: "kairo:batch", batchId: BATCH } }]);
  });

  it("rien à enchaîner : aucun appel", async () => {
    const d = deps();
    const result = await openQueue([], d.deps);
    assert.equal(result.ok, false);
    assert.equal(d.requests.length, 0);
  });

  it("une extension trop ancienne pour enchaîner : on le dit, on n'ouvre pas tout d'un coup", async () => {
    const asked: string[] = [];
    const d = queueDeps({
      send: async (_id: string, message: unknown) => {
        const type = (message as { type: string }).type;
        asked.push(type);
        // Elle ne connaît pas « kairo:queue » (aucune réponse), mais répond au ping.
        return type === "kairo:ping" ? { ok: true } : null;
      },
    } as never);
    const result = await openQueue(["app-1", "app-2"], d.deps);
    assert.equal(result.ok, false);
    assert.equal(result.ok ? null : result.outdated, true);
    assert.match(result.ok ? "" : result.message, /Mets à jour l'extension/);
    // Jamais de repli sur « ouvre tout le lot ».
    assert.deepEqual(asked, ["kairo:ping", "kairo:queue"]);
  });

  it("aucune extension : AUCUNE file n'est créée, la personne sait quoi installer", async () => {
    const d = queueDeps({ send: async () => null, installUrl: "https://chromewebstore.google.com/detail/kairo/abc" } as never);
    const result = await openQueue(["app-1", "app-2"], d.deps);
    assert.deepEqual(result.ok ? null : { missing: result.missing, help: result.help }, { missing: true, help: { label: "Installer l'extension", url: "https://chromewebstore.google.com/detail/kairo/abc" } });
    assert.equal(d.requests.length, 0);
  });

  it("installée mais muette : aucune file créée, « recharge-la »", async () => {
    const d = queueDeps({ send: async () => null, present: () => true } as never);
    const result = await openQueue(["app-1", "app-2"], d.deps);
    assert.equal(!result.ok && result.reload, true);
    assert.equal(d.requests.length, 0);
  });

  it("extension pas connectée, lot refusé, file sans adresse à ouvrir : chaque cas a sa phrase", async () => {
    const signedOut = await openQueue(["a", "b"], queueDeps({ send: async () => ({ ok: false, code: "unauthenticated" }) } as never).deps);
    assert.equal(signedOut.ok ? null : signedOut.signedOut, true);
    const refused = await openQueue(["a", "b"], queueDeps({ fetch: async () => new Response(JSON.stringify({ error: { code: "quota_exceeded", message: "Trop d'ouvertures en peu de temps. Réessaie dans quelques minutes." } }), { status: 429 }) } as never).deps);
    assert.match(refused.ok ? "" : refused.message, /Trop d'ouvertures/);
    const empty = await openQueue(["a", "b"], queueDeps({ send: async () => ({ ok: true, opened: 0, queued: 0 }) } as never).deps);
    assert.match(empty.ok ? "" : empty.message, /aucune adresse/);
  });
});

describe("le fichier de l'extension à installer à la main (guide /aide/extension)", () => {
  it("une adresse https ou un fichier servi par l'app sous /downloads/, et rien d'autre", () => {
    assert.equal(manualZipUrl("https://files.kairocareer.app/ext/kairo-copilot-0.3.0-unpacked.zip"), "https://files.kairocareer.app/ext/kairo-copilot-0.3.0-unpacked.zip");
    assert.equal(manualZipUrl(" /downloads/kairo-copilot.zip "), "/downloads/kairo-copilot.zip");
    for (const bad of [undefined, "", "http://x.example/a.zip", "javascript:alert(1)//.zip", "/downloads/../secret.zip", "https://x.example/a.exe", "//evil.example/a.zip"]) {
      assert.equal(manualZipUrl(bad), undefined, String(bad));
    }
  });
});
