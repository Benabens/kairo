import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { KairoError } from "../../core/errors.js";
import { InputRequiredSignal } from "../../core/interaction.js";
import { testCtx } from "../../testing/context.js";
import { IDS } from "../../testing/fixtures.js";
import { NO, writeDb, YES } from "../../testing/write-db.js";
import tool from "./mettre-de-cote.js";

const TODAY = "2026-01-10";
const call = (w: ReturnType<typeof writeDb>, offre_id: string, answers: Record<string, unknown> = {}) =>
  tool.run(testCtx({ db: w.client, answers }), { offre_id });

describe("outil mettre_de_cote", () => {
  it("question d'abord, puis une ligne « ignorée » comme le bouton Ignorer (sans timeline)", async () => {
    const w = writeDb(TODAY);
    await assert.rejects(call(w, IDS.googleStage), (e) => e instanceof InputRequiredSignal);
    assert.equal(w.db.application.length, 3);
    const out = await call(w, IDS.googleStage, { confirmer: YES });
    assert.equal(out.statut, "mise_de_cote");
    assert.equal(w.db.application.find((a) => a.opportunity_id === IDS.googleStage)?.status, "ignored");
    assert.equal(w.db.activity.length, 0);
  });

  it("déjà de côté : rien ; déjà au Pipeline : refusé (on oriente vers changer_etape), rien d'écrit", async () => {
    const w = writeDb(TODAY);
    assert.equal((await call(w, IDS.dropped)).statut, "deja_de_cote");
    await assert.rejects(call(w, IDS.acmeJob, { confirmer: YES }), (e) => e instanceof KairoError && e.code === "conflit");
    assert.equal(w.db.application.find((a) => a.opportunity_id === IDS.acmeJob)?.status, "interview");
  });

  it("refus et paywall : rien n'est écrit", async () => {
    const w = writeDb(TODAY);
    assert.equal((await call(w, IDS.googleStage, { confirmer: NO })).statut, "refusee");
    assert.equal(w.db.application.length, 3);
    const p = writeDb(TODAY, { access: false });
    await assert.rejects(call(p, IDS.googleStage, { confirmer: YES }), (e) => e instanceof KairoError && e.code === "abonnement_requis");
    assert.equal(p.db.application.length, 3);
  });

  it("rejeu de la confirmation : une seule ligne", async () => {
    const w = writeDb(TODAY);
    await call(w, IDS.googleStage, { confirmer: YES });
    assert.equal((await call(w, IDS.googleStage, { confirmer: YES })).statut, "deja_de_cote");
    assert.equal(w.db.application.filter((a) => a.opportunity_id === IDS.googleStage).length, 1);
  });
});
