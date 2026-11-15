/**
 * Garde-fou de couverture des firmes de tête — ce que l'app lit du rapport que le scraper
 * joint au journal des scans (`scrape_run.source_metrics.coverage`, `scraper/coverage_guard.py`).
 * Sans réseau ni base. Lancer : `npm test`.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

const { coverageFrom, coverageFirm, coverageReason, latestCoverage } = await import("../coverage");

const REPORT = {
  checked_at: "2026-10-20T22:00:00+00:00",
  stale_days: 3,
  gaps: [
    {
      firm: "Akuna Capital",
      category: "quant_trading",
      kind: "stale",
      reason: "source non lue avec succès depuis plus de 3 jours — HTTP 404",
      direct: 0,
      copies: 1,
      last_ok_at: "2026-10-14T22:00:00+00:00",
      sources: ["ats:greenhouse:akunacapital"],
    },
    {
      firm: "Citadel",
      category: "hedge_fund",
      kind: "uncovered",
      reason: "ses conditions d'utilisation interdisent le robot",
      direct: 0,
      copies: 2,
      last_ok_at: null,
      sources: [],
    },
  ],
};

describe("le rapport de couverture d'un scan", () => {
  it("se lit dans les métriques du run", () => {
    const got = coverageFrom({ boards: {}, coverage: REPORT });
    assert.ok(got);
    assert.equal(got.checkedAt, "2026-10-20T22:00:00+00:00");
    assert.equal(got.staleDays, 3);
    assert.deepEqual(
      got.gaps.map((g) => [g.firm, g.kind, g.direct, g.copies, g.lastOkAt]),
      [
        ["Akuna Capital", "stale", 0, 1, "2026-10-14T22:00:00+00:00"],
        ["Citadel", "uncovered", 0, 2, null],
      ],
    );
  });

  it("une firme suivie à la main se lit comme telle", () => {
    const manual = { firm: "Balyasny", category: "hedge_fund", kind: "manual", reason: "suivie à la main", direct: 0, copies: 3, last_ok_at: null, sources: [] };
    const got = coverageFrom({ coverage: { ...REPORT, gaps: [manual] } });
    assert.deepEqual(got?.gaps.map((g) => [g.firm, g.kind]), [["Balyasny", "manual"]]);
  });

  it("un run sans rapport (scan d'avant, base muette) n'en a pas", () => {
    assert.equal(coverageFrom({ boards: {} }), null);
    assert.equal(coverageFrom(null), null);
    assert.equal(coverageFrom({ coverage: "x" }), null);
  });

  it("une ligne illisible est laissée de côté, jamais inventée", () => {
    const got = coverageFrom({ coverage: { ...REPORT, gaps: [REPORT.gaps[0], { firm: 3 }, { firm: "X", kind: "other" }] } });
    assert.deepEqual(got?.gaps.map((g) => g.firm), ["Akuna Capital"]);
  });

  it("le dernier relevé fait foi", () => {
    const older = coverageFrom({ coverage: { ...REPORT, checked_at: "2026-10-19T06:00:00+00:00" } });
    const newer = coverageFrom({ coverage: REPORT });
    assert.equal(latestCoverage([{ coverage: null }, { coverage: older }, { coverage: newer }])?.checkedAt, REPORT.checked_at);
    assert.equal(latestCoverage([{ coverage: null }]), null);
  });

  it("présente les plateformes comme des noms propres et masque les erreurs techniques", () => {
    assert.equal(coverageFirm("avature"), "Avature");
    assert.equal(coverageFirm("citadel"), "Citadel");
    assert.equal(coverageReason("HTTPStatusError: Server error '503 Service Unavailable'"), "la source ne répond pas pour l'instant");
  });
});
