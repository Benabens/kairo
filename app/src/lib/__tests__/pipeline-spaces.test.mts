import { test } from "node:test";
import assert from "node:assert/strict";
import { otherSpacesWithApplications } from "../pipeline-spaces.ts";

const opp = (space: "stages" | "jobs" | "programmes") => ({ space });

test("espace vide : renvoie les autres espaces qui ont des candidatures, avec leur compte", () => {
  const state = {
    opportunities: {
      a: opp("stages"), b: opp("stages"), c: opp("jobs"), d: opp("programmes"), e: opp("jobs"),
    },
    applications: { a: {}, c: {}, d: {}, e: {} }, // b : offre sans candidature
  };
  assert.deepEqual(otherSpacesWithApplications(state, "stages"), [
    { id: "jobs", count: 2 },
    { id: "programmes", count: 1 },
  ]);
});

test("aucune candidature ailleurs : liste vide", () => {
  const state = {
    opportunities: { a: opp("stages"), c: opp("jobs") },
    applications: { a: {} },
  };
  assert.deepEqual(otherSpacesWithApplications(state, "stages"), []);
});

test("l'espace courant n'apparaît jamais dans la liste", () => {
  const state = {
    opportunities: { a: opp("jobs") },
    applications: { a: {} },
  };
  assert.deepEqual(otherSpacesWithApplications(state, "jobs"), []);
});
