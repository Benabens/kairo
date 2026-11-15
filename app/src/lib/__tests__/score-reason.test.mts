import assert from "node:assert/strict";
import { test } from "node:test";
import { scoreReasonText } from "../constants.ts";

test("les anciennes raisons anglaises ne s'affichent pas ; une raison française reste intacte", () => {
  assert.equal(scoreReasonText("Strong fit: relevant skills and internship experience."), "Raison détaillée en cours de mise à jour en français.");
  assert.equal(scoreReasonText("Expérience pertinente pour cette position en recherche."), "Expérience pertinente pour cette position en recherche.");
  assert.equal(scoreReasonText("[heuristique] titre et société seulement"), "titre et société seulement");
});
