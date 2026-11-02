import assert from "node:assert/strict";
import { describe, it } from "node:test";

const { MOCK_SENTINEL_RUNS, parseRuns, secondsLabel, stepHealth } = await import("../sentinel-health");

describe("Santé : passages de la sentinelle (migration 197)", () => {
  it("lit les lignes de sentinel_run et ignore ce qui est illisible", () => {
    const runs = parseRuns([
      ...MOCK_SENTINEL_RUNS,
      { started_at: 3, steps: [] },
      { started_at: "2026-11-02T07:17:00Z", ok: true, steps: [{ id: "pages", status: "rouge" }, { id: "callback", status: "ok", ms: 900 }] },
    ]);
    assert.equal(runs.length, 3);
    assert.deepEqual(runs[2]!.steps, [{ id: "callback", label: "callback", status: "ok", ms: 900, detail: "" }]);
    assert.deepEqual(parseRuns(null), []);
  });

  it("par étape : dernier état vraiment joué (pas « skip »), au vert sur 24 h, médiane", () => {
    const health = stepHealth(parseRuns(MOCK_SENTINEL_RUNS), new Date("2026-11-02T10:00:00Z"));
    const link = health.find((h) => h.id === "email-link")!;
    assert.equal(link.last?.status, "fail");
    assert.equal(link.ran, 1);
    assert.equal(link.ok, 0);
    const landing = health.find((h) => h.id === "landing")!;
    assert.deepEqual([landing.ok, landing.ran, landing.medianMs], [2, 2, 3150]);
    assert.deepEqual(health.map((h) => h.id), ["landing", "email-link", "pages"]);
  });

  it("au-delà de 24 h, un passage ne compte plus dans le taux mais reste le dernier état", () => {
    const [pages] = stepHealth(parseRuns([MOCK_SENTINEL_RUNS[0]]), new Date("2026-11-04T10:00:00Z")).filter((h) => h.id === "pages");
    assert.equal(pages!.ran, 0);
    assert.equal(pages!.last?.status, "ok");
    assert.equal(pages!.medianMs, null);
  });

  it("durées lisibles", () => {
    assert.equal(secondsLabel(null), "—");
    assert.equal(secondsLabel(3150), "3,1 s");
    assert.equal(secondsLabel(21000), "21 s");
  });
});
