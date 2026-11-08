import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fixedClock } from "../../core/clock.js";
import { readCourrier } from "../../kairo/courrier.js";
import { CAP, capDb, TODAY } from "../../testing/capacites-db.js";
import { envelope, modernMeta, testAuth, testCtx, testEngine } from "../../testing/context.js";
import file from "./courrier-a-verifier.js";

describe("courrier_a_verifier", () => {
  it("rend la file paginee sans jamais rendre le corps ou l'objet de l'e-mail", async () => {
    const w = capDb();
    const pending = w.db.mail_message.find((m) => m.id === "c9000000-0000-4000-8000-000000000002");
    assert.ok(pending);
    w.db.mail_message.push({ ...pending, id: "c9000000-0000-4000-8000-000000000005", received_at: "2026-01-08T07:00:00Z" });
    const first = await file.run(testCtx({ db: w.client, clock: fixedClock(TODAY) }), { limite: 1 });
    assert.equal(first.messages.length, 1);
    assert.equal(first.messages[0].expediteur, "talent-mail.example");
    assert.equal(first.messages[0].raison, "domaine de l'employeur non prouvé");
    assert.deepEqual(first.messages[0].candidatures, [
      { id: CAP.appTracked, entreprise: "Nova Trading", intitule: "Data Intern", lieu: "Amsterdam, Netherlands", date: null },
    ]);
    assert.ok(first.curseur_suivant);
    assert.doesNotMatch(JSON.stringify(first), /CORPS-EMAIL|Next steps/);
  });

  it("lit exactement la meme file pending que courrier, y compris pendant un reessai", async () => {
    const w = capDb();
    const pending = w.db.mail_message.find((m) => m.id === "c9000000-0000-4000-8000-000000000002");
    assert.ok(pending);
    pending.next_try_at = "2026-01-09T12:00:00Z";
    const out = await file.run(testCtx({ db: w.client, clock: fixedClock(TODAY) }), { limite: 20 });
    const journal = await readCourrier(w.client, { jours: 365, decision: "a_verifier", limite: 20 }, TODAY);
    assert.deepEqual(
      out.messages.map((m) => m.id),
      [pending.id],
    );
    assert.deepEqual(
      out.messages.map((m) => m.id),
      journal.messages.map((m) => m.message_id),
    );
  });
});

describe("appliquer_courrier sans elicitation", () => {
  it("apercu, confirme via le RPC de l'app, puis annule", async () => {
    const w = capDb();
    const engine = await testEngine();
    const call = async (name: string, args: Record<string, unknown>) => {
      const r = await engine.handle(envelope("tools/call", { name, arguments: args, _meta: modernMeta({}) }, { auth: testAuth(w.client) }));
      assert.notEqual(r.isError, true, JSON.stringify(r.content));
      return r.structuredContent as Record<string, unknown>;
    };
    const id = "c9000000-0000-4000-8000-000000000002";
    const question = await call("appliquer_courrier", { id });
    assert.equal(question.statut, "question");
    assert.deepEqual(
      (question.choix as Array<{ arguments: Record<string, unknown> }>).map((c) => c.arguments),
      [{ action: "rattacher", candidature_id: CAP.appTracked }, { action: "ignorer" }],
    );
    const preview = await call("appliquer_courrier", { id, candidature_id: CAP.appTracked, action: "rattacher" });
    assert.equal(preview.statut, "apercu");
    assert.equal(w.db.mail_message.find((m) => m.id === id)?.fate, "pending");
    const done = await call("appliquer_courrier", { id, candidature_id: CAP.appTracked, action: "rattacher", confirme: true });
    assert.equal(done.statut, "applique");
    assert.equal(w.db.mail_message.find((m) => m.id === id)?.fate, "applied");
    const jeton = (done.annulation as { jeton: string }).jeton;
    await call("annuler", { jeton, confirme: true });
    assert.equal(w.db.mail_message.find((m) => m.id === id)?.fate, "undone");
  });
});
