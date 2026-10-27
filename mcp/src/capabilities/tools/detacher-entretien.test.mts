import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { KairoError } from "../../core/errors.js";
import { InputRequiredSignal } from "../../core/interaction.js";
import { CAP } from "../../testing/capacites-db.js";
import { app, ctx, rattacherDb as db, eventsOf, IV, iv, link, MLP } from "../../testing/rattacher-db.js";
import type { WriteDb } from "../../testing/write-db.js";
import { NO, YES } from "../../testing/write-db.js";
import detacher from "./detacher-entretien.js";

const unlink = (w: WriteDb, entretien_id: string, answers: Record<string, unknown> = {}) => detacher.run(ctx(w, answers), { entretien_id });

describe("outil detacher_entretien", () => {
  it("retire le lien seul, comme l'app : parcours et colonne intacts, l'étape lue dans la timeline", async () => {
    const w = db();
    await link(w, IV.past, MLP.app, { confirmer: YES });
    const card = { ...app(w, MLP.app) };
    await assert.rejects(unlink(w, IV.past), (e) => e instanceof InputRequiredSignal);
    const out = await unlink(w, IV.past, { confirmer: YES });
    assert.equal(out.statut, "detache");
    assert.equal(iv(w, IV.past).application_id, null);
    assert.deepEqual(app(w, MLP.app), card);
    assert.equal(eventsOf(w, MLP.app).length, 2);
    assert.equal(out.ancienne_candidature?.id, MLP.app);
    assert.match(out.message, /l'étape « Entretien technique » du 2026-01-08 reste dans son parcours/);
    assert.match(out.message, /la carte reste en Entretien/);
  });

  it("rattaché sans étape (ancien rattachement) : ne prétend pas qu'une étape reste", async () => {
    const w = db();
    const out = await unlink(w, CAP.interviewAcme, { confirmer: YES });
    assert.equal(out.statut, "detache");
    assert.match(out.message, /son parcours n'est pas touché/);
  });

  it("déjà détaché : rien à faire ; refus : rien d'écrit ; paywall vérifié avant la question", async () => {
    const w = db();
    assert.equal((await unlink(w, IV.past)).statut, "deja_detache");
    assert.equal((await unlink(w, CAP.interviewAcme, { confirmer: NO })).statut, "refusee");
    assert.notEqual(iv(w, CAP.interviewAcme).application_id, null);
    const p = db({ access: false });
    await assert.rejects(unlink(p, CAP.interviewAcme), (e) => e instanceof KairoError && e.code === "abonnement_requis");
    assert.notEqual(iv(p, CAP.interviewAcme).application_id, null);
  });

  it("annotations : retire un lien (destructif), rejouable", () => {
    assert.deepEqual(detacher.annotations, { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false });
  });
});
