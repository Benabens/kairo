import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fixedClock } from "../../core/clock.js";
import { InputRequiredSignal } from "../../core/interaction.js";
import { testCtx } from "../../testing/context.js";
import { IDS } from "../../testing/fixtures.js";
import { writeDb, YES } from "../../testing/write-db.js";
import tool from "./marquer-candidate.js";

describe("outil marquer_candidate", () => {
  it("crée la carte et la date en un seul accord, puis rend une annulation", async () => {
    const w = writeDb("2026-11-07");
    const ctx = (answers: Record<string, unknown> = {}) => testCtx({ db: w.client, answers, clock: fixedClock("2026-11-07") });
    await assert.rejects(tool.run(ctx(), { offre_id: IDS.googleStage, date: "2026-10-12" }), (e) => e instanceof InputRequiredSignal);
    assert.equal(
      w.db.application.some((a) => a.opportunity_id === IDS.googleStage),
      false,
    );
    const out = await tool.run(ctx({ confirmer: YES }), { offre_id: IDS.googleStage, date: "2026-10-12", source: "saisie" });
    const row = w.db.application.find((a) => a.id === out.candidature_id);
    assert.equal(row?.status, "applied");
    assert.equal(row?.applied_at, "2026-10-12");
    assert.ok(out.annulation?.jeton);
  });

  it("accepte plusieurs offre_ids sans carte avec une seule confirmation", async () => {
    const w = writeDb("2026-11-07");
    const ctx = testCtx({ db: w.client, answers: { confirmer: YES }, clock: fixedClock("2026-11-07") });
    const out = await tool.run(ctx, { offre_ids: [IDS.googleStage, IDS.unscored], date: "2026-11-04" });
    assert.equal(out.candidature_ids.length, 2);
    assert.equal(w.db.application.filter((a) => out.candidature_ids.includes(String(a.id)) && a.status === "applied").length, 2);
    assert.ok(out.annulation?.jeton);
  });
});
