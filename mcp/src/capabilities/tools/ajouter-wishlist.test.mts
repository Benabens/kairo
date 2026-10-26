import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { KairoError } from "../../core/errors.js";
import { InputRequiredSignal } from "../../core/interaction.js";
import { testCtx } from "../../testing/context.js";
import { IDS } from "../../testing/fixtures.js";
import { NO, writeDb, YES } from "../../testing/write-db.js";
import tool from "./ajouter-wishlist.js";

const TODAY = "2026-01-10";
const call = (w: ReturnType<typeof writeDb>, offre_id: string, answers: Record<string, unknown> = {}) =>
  tool.run(testCtx({ db: w.client, answers }), { offre_id });

describe("outil ajouter_wishlist", () => {
  it("demande d'abord la confirmation, sans rien écrire", async () => {
    const w = writeDb(TODAY);
    await assert.rejects(call(w, IDS.googleStage), (e) => e instanceof InputRequiredSignal && e.key === "confirmer");
    assert.equal(w.db.application.length, 3);
    assert.equal(w.db.activity.length, 0);
  });

  it("après le oui : candidature « Repéré » créée + une ligne de timeline, comme « Suivre »", async () => {
    const w = writeDb(TODAY);
    const out = await call(w, IDS.googleStage, { confirmer: YES });
    assert.equal(out.statut, "ajoutee");
    assert.equal(out.candidature?.etape, "Repéré");
    const row = w.db.application.find((a) => a.opportunity_id === IDS.googleStage);
    assert.equal(row?.status, "saved");
    assert.equal(row?.notes, null);
    assert.equal(w.db.activity.length, 1);
    assert.equal(w.db.activity[0].type, "status_change");
    assert.match(String(w.db.activity[0].content), /note 92/);
  });

  it("refus (decline, ou case décochée) : rien n'est écrit", async () => {
    for (const answer of [NO, { action: "accept", content: { confirmer: false } }, { action: "cancel" }]) {
      const w = writeDb(TODAY);
      const out = await call(w, IDS.googleStage, { confirmer: answer });
      assert.equal(out.statut, "refusee");
      assert.equal(w.db.application.length, 3);
      assert.equal(w.db.activity.length, 0);
    }
  });

  it("offre déjà suivie : aucune question, aucune écriture", async () => {
    const w = writeDb(TODAY);
    const out = await call(w, IDS.acmeJob);
    assert.equal(out.statut, "deja_suivie");
    assert.equal(out.candidature?.etape, "Entretien");
  });

  it("rejeu de la confirmation (même requête) : une seule candidature, une seule ligne de timeline", async () => {
    const w = writeDb(TODAY);
    await call(w, IDS.googleStage, { confirmer: YES });
    const again = await call(w, IDS.googleStage, { confirmer: YES });
    assert.equal(again.statut, "deja_suivie");
    assert.equal(w.db.application.filter((a) => a.opportunity_id === IDS.googleStage).length, 1);
    assert.equal(w.db.activity.length, 1);
  });

  it("paywall : refusé AVANT la question, rien d'écrit", async () => {
    const w = writeDb(TODAY, { access: false });
    await assert.rejects(call(w, IDS.googleStage), (e) => e instanceof KairoError && e.code === "abonnement_requis");
    assert.equal(w.db.application.length, 3);
  });

  it("offre inconnue ou retirée : erreurs typées", async () => {
    const w = writeDb(TODAY);
    await assert.rejects(call(w, "00000000-0000-4000-8000-000000000000"), (e) => e instanceof KairoError && e.code === "introuvable");
    await assert.rejects(call(w, IDS.expiredHighScore), (e) => e instanceof KairoError && e.code === "entree_invalide");
  });

  it("annotations honnêtes : écrit, n'écrase rien, rejouable", () => {
    assert.deepEqual(tool.annotations, { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false });
  });
});
