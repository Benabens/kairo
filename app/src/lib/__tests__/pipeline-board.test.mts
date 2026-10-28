import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_PIPELINE_PREFS,
  limitOf,
  parsePipelinePrefs,
  wipState,
  withLimit,
} from "../pipeline-board.ts";

test("réglages : ce qui n'a pas la bonne forme est écarté, le reste est gardé", () => {
  assert.deepEqual(parsePipelinePrefs(null), DEFAULT_PIPELINE_PREFS);
  assert.deepEqual(parsePipelinePrefs("{}"), DEFAULT_PIPELINE_PREFS);
  assert.deepEqual(parsePipelinePrefs([1, 2]), DEFAULT_PIPELINE_PREFS);
  assert.deepEqual(
    parsePipelinePrefs({
      limits: { interview: 3, replied: null, saved: 0, applied: 2.5, offer: 100, rejected: 4, nimporte: 2 },
      collapsed: ["offer", "saved", "offer", "rejected", 7],
      lanes: "space",
      laneOpen: { "space:jobs": true, "tier:top": false, "space:mars": true, "tier:good": "oui", all: true },
      autre: "ignoré",
    }),
    {
      limits: { interview: 3, replied: null },
      collapsed: ["saved", "offer"], // dans l'ordre des colonnes, sans doublon
      lanes: "space",
      laneOpen: { "space:jobs": true, "tier:top": false },
    },
  );
  assert.equal(parsePipelinePrefs({ lanes: "diagonale" }).lanes, "none");
});

test("limite d'en-cours : celle de la personne, sinon celle par défaut, sinon aucune", () => {
  const none = DEFAULT_PIPELINE_PREFS;
  assert.equal(limitOf(none, "interview"), 4);
  assert.equal(limitOf(none, "replied"), 5);
  assert.equal(limitOf(none, "saved"), null);
  assert.equal(limitOf(none, "applied"), null);
  assert.equal(limitOf(none, "offer"), null);

  const set = withLimit(none, "saved", 10);
  assert.equal(limitOf(set, "saved"), 10);
  // Retirer la limite par défaut est un choix : il tient, la valeur par défaut ne revient pas.
  const removed = withLimit(set, "interview", null);
  assert.equal(limitOf(removed, "interview"), null);
  assert.deepEqual(parsePipelinePrefs(JSON.parse(JSON.stringify(removed))), removed);
  // Hors bornes : rien ne change.
  assert.equal(withLimit(none, "saved", 0), none);
  assert.equal(withLimit(none, "saved", 100), none);
  assert.equal(withLimit(none, "saved", 2.5), none);
});

test("état d'une limite : rien sans limite, ambre dès qu'elle est atteinte", () => {
  assert.equal(wipState(12, null), "none");
  assert.equal(wipState(3, 4), "under");
  assert.equal(wipState(4, 4), "reached");
  assert.equal(wipState(5, 4), "over");
  assert.equal(wipState(0, 1), "under");
});
