/**
 * Outils d'écriture branchés sur le VRAI moteur (registre découvert) : confirmation par MRTR
 * (2026-07-28) et par `elicitation/create` (2025-11-25, client du SDK), rejeu et altération du
 * `requestState`, client sans élicitation. Rien ne doit être écrit avant le « oui ».
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type CallToolResult, ElicitRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { connectedClient, envelope, modernMeta, testAuth, testEngine } from "../../testing/context.js";
import { APP_IDS, IDS } from "../../testing/fixtures.js";
import { writeDb, YES } from "../../testing/write-db.js";

const TODAY = "2026-01-10";
const FORM = { elicitation: { form: {} } };

type R = Record<string, unknown>;
const meta = (caps: R = FORM) => ({ _meta: modernMeta(caps) });

describe("écritures par le moteur — 2026-07-28 (MRTR)", () => {
  it("1er appel : InputRequiredResult + requestState, rien d'écrit ; 2e appel avec la réponse : écrit", async () => {
    const engine = await testEngine();
    const w = writeDb(TODAY);
    const auth = testAuth(w.client);
    const params = { name: "ajouter_wishlist", arguments: { offre_id: IDS.googleStage }, ...meta() };
    const first = await engine.handle(envelope("tools/call", params, { auth }));
    assert.equal(first.resultType, "input_required");
    const req = (first.inputRequests as R).confirmer as { method: string; params: { mode: string; requestedSchema: R } };
    assert.equal(req.method, "elicitation/create");
    assert.equal(req.params.mode, "form");
    assert.deepEqual(Object.keys(req.params.requestedSchema.properties as R), ["confirmer"]);
    assert.equal(typeof first.requestState, "string");
    assert.equal(w.db.application.length, 3);

    const retry = { ...params, requestState: first.requestState, inputResponses: { confirmer: YES } };
    const second = await engine.handle(envelope("tools/call", retry, { auth }));
    assert.equal(second.resultType, "complete");
    assert.equal((second.structuredContent as R).statut, "ajoutee");
    assert.equal(w.db.application.length, 4);

    // Rejeu du même requestState : refusé par le moteur (usage unique, audit S2), aucune seconde écriture.
    await assert.rejects(engine.handle(envelope("tools/call", retry, { auth })), (e: { code: number }) => e.code === -32602);
    assert.equal(w.db.application.length, 4);
    assert.equal(w.db.activity.length, 1);
  });

  it("requestState présenté sur d'autres arguments, ou par un autre compte : refusé, rien d'écrit", async () => {
    const engine = await testEngine();
    const w = writeDb(TODAY);
    const auth = testAuth(w.client);
    const params = { name: "mettre_de_cote", arguments: { offre_id: IDS.googleStage }, ...meta() };
    const first = await engine.handle(envelope("tools/call", params, { auth }));
    const forged = {
      ...params,
      arguments: { offre_id: IDS.noDeadline },
      requestState: first.requestState,
      inputResponses: { confirmer: YES },
    };
    // Rejet = erreur JSON-RPC -32602 (MRTR « MUST reject »), jamais un résultat d'outil.
    const rejected = (e: { code: number; data: R }) => e.code === -32602 && (e.data.kairo as R).code === "entree_invalide";
    await assert.rejects(engine.handle(envelope("tools/call", forged, { auth })), rejected);
    await assert.rejects(
      engine.handle(
        envelope(
          "tools/call",
          { ...params, requestState: first.requestState, inputResponses: { confirmer: YES } },
          { auth: testAuth(w.client, "00000000-0000-4000-8000-0000000000bb") },
        ),
      ),
      rejected,
    );
    assert.equal(w.db.application.length, 3);
  });

  it("refus par MRTR : résultat complet « refusee », rien d'écrit", async () => {
    const engine = await testEngine();
    const w = writeDb(TODAY);
    const auth = testAuth(w.client);
    const params = { name: "changer_etape", arguments: { candidature_id: APP_IDS.interview, etape: "offer" }, ...meta() };
    const first = await engine.handle(envelope("tools/call", params, { auth }));
    const r = await engine.handle(
      envelope(
        "tools/call",
        { ...params, requestState: first.requestState, inputResponses: { confirmer: { action: "decline" } } },
        { auth },
      ),
    );
    assert.equal((r.structuredContent as R).statut, "refusee");
    assert.equal(w.db.application.find((a) => a.id === APP_IDS.interview)?.status, "interview");
  });

  it("client sans élicitation : APERÇU (jamais une erreur, aucune question envoyée), rien d'écrit ; confirme: true → écrit", async () => {
    const engine = await testEngine();
    const w = writeDb(TODAY);
    const auth = testAuth(w.client);
    const call = (args: R) => engine.handle(envelope("tools/call", { name: "ajouter_wishlist", arguments: args, ...meta({}) }, { auth }));
    const preview = await call({ offre_id: IDS.googleStage });
    assert.equal(preview.resultType, "complete");
    assert.notEqual(preview.isError, true);
    assert.equal(preview.inputRequests, undefined);
    assert.equal((preview.structuredContent as R).statut, "apercu");
    assert.equal(w.db.application.length, 3);
    // `confirme` mal formé (texte, 1…) : toujours un aperçu.
    assert.equal(((await call({ offre_id: IDS.googleStage, confirme: "true" })).structuredContent as R).statut, "apercu");
    assert.equal(w.db.application.length, 3);

    const done = await call({ offre_id: IDS.googleStage, confirme: true });
    assert.equal((done.structuredContent as R).statut, "ajoutee");
    assert.equal(w.db.application.length, 4);
  });

  it("paywall : isError abonnement_requis, sans question", async () => {
    const engine = await testEngine();
    const w = writeDb(TODAY, { access: false });
    const r = await engine.handle(
      envelope(
        "tools/call",
        { name: "noter_candidature", arguments: { candidature_id: APP_IDS.interview, note: "x" }, ...meta() },
        { auth: testAuth(w.client) },
      ),
    );
    assert.equal(r.isError, true);
    assert.equal(((r._meta as R)["app.kairocareer/error"] as R).code, "abonnement_requis");
    assert.equal(w.db.activity.length, 0);
  });
});

describe("écritures par le moteur — 2025-11-25 (client du SDK, elicitation/create)", () => {
  it("le serveur pose la question au client ; oui → écrit ; non → rien", async () => {
    for (const [answer, expected, rows] of [
      [{ action: "accept", content: { confirmer: true } }, "ajoutee", 4],
      [{ action: "decline" }, "refusee", 3],
    ] as const) {
      const w = writeDb(TODAY);
      const client = await connectedClient(await testEngine(), { auth: testAuth(w.client), capabilities: { elicitation: {} } });
      const asked: string[] = [];
      client.setRequestHandler(ElicitRequestSchema, async (req) => {
        asked.push(req.params.message);
        return answer;
      });
      const r = (await client.callTool({ name: "ajouter_wishlist", arguments: { offre_id: IDS.googleStage } })) as CallToolResult;
      assert.notEqual(r.isError, true);
      assert.equal((r.structuredContent as R).statut, expected);
      assert.equal(asked.length, 1);
      assert.match(asked[0], /Google — Software Engineering Intern/);
      assert.equal(w.db.application.length, rows);
    }
  });

  it("client legacy sans élicitation : aperçu (pas une erreur), rien d'écrit ; confirme: true → la préparation part", async () => {
    const w = writeDb(TODAY);
    const client = await connectedClient(await testEngine(), { auth: testAuth(w.client) });
    const args = { candidature_id: APP_IDS.interview };
    const r = (await client.callTool({ name: "preparer_candidature", arguments: args })) as CallToolResult;
    assert.notEqual(r.isError, true);
    assert.equal((r.structuredContent as R).statut, "apercu");
    assert.equal(w.db.apply_job.length, 0);
    const ok = (await client.callTool({ name: "preparer_candidature", arguments: { ...args, confirme: true } })) as CallToolResult;
    assert.notEqual(ok.isError, true);
    assert.equal(w.db.apply_job.length, 1);
  });

  it("tools/list legacy : pas de `execution.taskSupport` (Tasks 2026 = ère moderne seulement)", async () => {
    const client = await connectedClient(await testEngine());
    const { tools } = await client.listTools();
    const prep = tools.find((t) => t.name === "preparer_candidature") as R;
    assert.equal(prep.execution, undefined);
  });
});
