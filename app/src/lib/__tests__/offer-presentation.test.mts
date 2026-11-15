import test from "node:test";
import assert from "node:assert/strict";
import { presentedOfferFacts } from "../offer-presentation.ts";

test("une copie Samsara affiche le San Francisco écrit dans son titre", () => {
  assert.deepEqual(
    presentedOfferFacts({ title: "Software Engineering Internship - San Francisco", location: "Jersey City, NJ, US", source: "indeed", scoreReason: "Lieu : Jersey City, NJ, US" }),
    { location: "San Francisco", reason: "Lieu : San Francisco" },
  );
  assert.deepEqual(
    presentedOfferFacts({ title: "Software Engineering Internship - San Francisco", location: "Jersey City, NJ, US", source: "ats:greenhouse:samsara", scoreReason: "Lieu : Jersey City, NJ, US" }),
    { location: "Jersey City, NJ, US", reason: "Lieu : Jersey City, NJ, US" },
  );
  assert.deepEqual(
    presentedOfferFacts({ title: "Internship - San Francisco", location: "", source: "indeed", scoreReason: "Bon profil" }),
    { location: "San Francisco", reason: "Bon profil" },
  );
});
