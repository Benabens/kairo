// Filtre « Score » de la barre de l'Inbox : un seuil, tout, ou une corbeille (13/10).
import assert from "node:assert/strict";
import { describe, it } from "node:test";

const { countOfScoreFilter, DEFAULT_SCORE_FILTER, isScoreFilter, SCORE_FILTER_OPTIONS, tiersOfScoreFilter } = await import("../inbox");
const { RELEVANT_TIER_IDS } = await import("../inbox-view");

describe("filtre Score de la barre", () => {
  it("un seuil cumule les paliers au-dessus de lui", () => {
    assert.deepEqual(tiersOfScoreFilter("90"), ["top"]);
    assert.deepEqual(tiersOfScoreFilter("80"), ["top", "great"]);
    assert.deepEqual(tiersOfScoreFilter("70"), ["top", "great", "good"]);
    assert.deepEqual(tiersOfScoreFilter("60"), ["top", "great", "good", "fair"]);
  });
  it("« toutes » = tous les pertinents, jamais une corbeille", () => {
    assert.deepEqual(tiersOfScoreFilter("all"), RELEVANT_TIER_IDS);
  });
  it("une corbeille est lue seule", () => {
    assert.deepEqual(tiersOfScoreFilter("dropped"), ["dropped"]);
    assert.deepEqual(tiersOfScoreFilter("unscored"), ["unscored"]);
  });
  it("le défaut est 70+, et chaque option est reconnue", () => {
    assert.equal(DEFAULT_SCORE_FILTER, "70");
    for (const o of SCORE_FILTER_OPTIONS) assert.ok(isScoreFilter(o.id));
    assert.equal(isScoreFilter("50"), false);
  });
  it("le compteur d'un filtre est la somme de ses paliers", () => {
    const counts = { top: 7, great: 90, good: 448, fair: 487, weak: 9435, dropped: 1284, unscored: 1537 };
    assert.equal(countOfScoreFilter("80", counts), 97);
    assert.equal(countOfScoreFilter("70", counts), 545);
    assert.equal(countOfScoreFilter("all", counts), 10467);
    assert.equal(countOfScoreFilter("dropped", counts), 1284);
  });
});
