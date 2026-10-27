import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fixedClock } from "../../core/clock.js";
import { bareClient, CAP, CAP_SENTINELS, TODAY } from "../../testing/capacites-db.js";
import { testCtx } from "../../testing/context.js";
import { ctx, rattacherDb as db, IV, MLP } from "../../testing/rattacher-db.js";
import type { WriteDb } from "../../testing/write-db.js";
import aRattacher from "./entretiens-a-rattacher.js";

const list = (w: WriteDb, input: Record<string, unknown> = {}) => aRattacher.run(ctx(w), input);

describe("outil entretiens_a_rattacher", () => {
  it("les entretiens sans candidature, avec les candidatures de la même entreprise (nom ou alias explicite)", async () => {
    const w = db();
    const out = await list(w);
    assert.equal(out.disponible, true);
    const ids = out.entretiens.map((e) => e.id);
    assert.ok(!ids.includes(CAP.interviewNova) && !ids.includes(CAP.interviewAcme), "déjà rattachés : absents");
    const past = out.entretiens.find((e) => e.id === IV.past);
    assert.deepEqual(
      past?.candidatures.map((c) => [c.candidature_id, c.raison]),
      [[MLP.app, "même nom"]],
    );
    const alias = out.entretiens.find((e) => e.id === IV.alias);
    assert.deepEqual(new Set(alias?.candidatures.map((c) => c.candidature_id)), new Set([CAP.appRefused, CAP.appTracked]));
    assert.ok(alias?.candidatures.every((c) => c.raison === "alias du Réseau"));
    assert.ok(!JSON.stringify(out).includes(CAP_SENTINELS.interviewNotes));
    assert.match(aRattacher.render(out), /alias du Réseau/);
  });

  it("une candidature mise de côté n'est pas proposée (comme le formulaire de l'app)", async () => {
    const w = db();
    const row = w.db.application.find((a) => a.id === MLP.app);
    if (row) row.status = "ignored";
    const past = (await list(w)).entretiens.find((e) => e.id === IV.past);
    assert.deepEqual(past?.candidatures, []);
  });

  it("filtre par entreprise ; sans candidature, les entreprises suivies sont rendues (noms exacts)", async () => {
    const w = db();
    const only = await list(w, { entreprise: "Millennium Management" });
    assert.deepEqual(only.entretiens.map((e) => e.id).sort(), [IV.past, IV.upcoming, CAP.interviewMillennium].sort());
    w.db.application = w.db.application.filter((a) => a.id !== MLP.app);
    const none = await list(w, { entreprise: "Millennium Management" });
    assert.ok(none.entretiens.every((e) => e.candidatures.length === 0));
    assert.ok(none.entreprises_suivies.includes("Nova Trading"));
    assert.match(aRattacher.render(none), /aucune candidature suivie/);
  });

  it("base sans la page Entretiens (142) : le dit", async () => {
    const out = await aRattacher.run(testCtx({ db: bareClient(), clock: fixedClock(TODAY) }), {});
    assert.equal(out.disponible, false);
    assert.match(aRattacher.render(out), /pas encore/);
  });

  it("annotations : lecture seule", () => {
    assert.deepEqual(aRattacher.annotations, { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false });
  });
});
