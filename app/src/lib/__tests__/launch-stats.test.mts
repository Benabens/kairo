import assert from "node:assert/strict";
import { describe, it } from "node:test";

const { dayLabel, parseLaunchStats, ratio } = await import("../launch-stats");

describe("compteur de lancement", () => {
  it("lit la réponse de launch_stats, jours du plus récent au plus ancien", () => {
    const out = parseLaunchStats({
      since: "2026-10-11",
      totals: { signups: 3, onboarded: 2, activated: 1, eligible_j7: 1, active_j7: 0 },
      by_day: [
        { day: "2026-10-12", signups: 1, onboarded: 1, activated: 1 },
        { day: "2026-10-19", signups: 2, onboarded: 1, activated: 0 },
      ],
      by_source: [{ source: "linkedin", campaign: "lancement-oct26", signups: 2, activated: 1, eligible_j7: 0, active_j7: 0 }],
    });
    assert.deepEqual(out.totals, { signups: 3, onboarded: 2, activated: 1, eligibleJ7: 1, activeJ7: 0 });
    assert.deepEqual(out.days.map((d) => d.day), ["2026-10-19", "2026-10-12"]);
    assert.equal(out.sources[0].source, "linkedin");
  });

  it("une forme inattendue donne des zéros, pas une erreur", () => {
    const out = parseLaunchStats(null);
    assert.equal(out.totals.signups, 0);
    assert.deepEqual(out.days, []);
    assert.deepEqual(parseLaunchStats({ by_day: [{ day: "pas une date" }], totals: { signups: -3 } }).days, []);
    assert.equal(parseLaunchStats({ totals: { signups: "4" } }).totals.signups, 4);
  });

  it("formate les ratios et les jours", () => {
    assert.equal(ratio(3, 5), "3 / 5 · 60 %");
    assert.equal(ratio(0, 0), "—");
    assert.equal(dayLabel("2026-10-18"), "18 oct.");
  });
});
