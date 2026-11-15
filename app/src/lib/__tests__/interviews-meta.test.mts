import assert from "node:assert/strict";
import test from "node:test";

import { interviewMeta } from "../interviews/model.ts";

test("la méta d'un entretien retire les valeurs vides avant les séparateurs", () => {
  assert.deepEqual(interviewMeta({ platform: "  ", language: " C++ ", durationMinutes: null }), ["C++"]);
});
