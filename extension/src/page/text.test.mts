/**
 * Correspondance valeur ↔ options : mêmes règles que scraper/apply/profile.py (les cas
 * viennent de ses tests, scraper/tests/test_apply_epure.py et test_apply_greenhouse_react.py).
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { bestOption, nationalNumber, normalize, sameShown, variants } from "./text.ts";

const SCHOOLS = ["Ecole Polytechnique", "Ecole Polytechnique Fédérale de Lausanne", "ETH Zurich"];
const EPFL = "EPFL — Swiss Federal Institute of Technology Lausanne";

test("normalize neutralise accents, casse et ponctuation", () => {
  assert.equal(normalize("École — Fédérale"), "ecole federale");
  assert.equal(normalize("  N/A - I do not reside  "), "n a i do not reside");
});

test("un alias exact retrouve la vraie option, « EPFL » seul non", () => {
  for (const alias of ["École Polytechnique Fédérale de Lausanne", "ecole polytechnique fédérale DE lausanne."]) {
    assert.equal(bestOption(SCHOOLS, variants(EPFL, [alias])), SCHOOLS[1]);
  }
  assert.equal(bestOption(SCHOOLS, variants(EPFL, ["EPFL"])), null);
});

test("jamais de sous-chaîne : une autre école n'est pas l'EPFL, Kansas n'est pas Arkansas", () => {
  assert.equal(bestOption(SCHOOLS, variants(EPFL)), null);
  assert.equal(bestOption(["Arkansas", "Kansas"], ["Kansas"]), "Kansas");
  assert.equal(bestOption(["Arkansas"], ["Kansas"]), null);
  assert.equal(bestOption(["Electrical Engineering", "Other"], ["Communication Systems"]), null);
});

test("mêmes mots dans un autre ordre : retenue seulement si une seule option y répond", () => {
  assert.equal(bestOption(["Lausanne, Ecole Polytechnique Fédérale de", "ETH Zurich"], ["Ecole Polytechnique Fédérale de Lausanne"]), "Lausanne, Ecole Polytechnique Fédérale de");
  assert.equal(bestOption(["Science, Computer", "Computer Science"], ["computer science"]), "Computer Science");
  assert.equal(bestOption(["Science Computer", "Science, Computer"], ["computer science."]), null);
});

test("numéro national : l'indicatif est retiré, les séparateurs du profil gardés", () => {
  assert.equal(nationalNumber("+33 7 69 95 30 33", "33"), "7 69 95 30 33");
  assert.equal(nationalNumber("+41 21 555 01 02", "41"), "21 555 01 02");
});

test("la page montre-t-elle la valeur voulue", () => {
  assert.equal(sameShown("École Polytechnique", "ecole polytechnique"), true);
  assert.equal(sameShown(["Web", "Backend"], ["Backend", "Web"]), true);
  assert.equal(sameShown("", "Yes"), false);
  assert.equal(sameShown("+33 7 69 95 30 33", "+33769953033", { phone: true }), true);
  assert.equal(sameShown("+1 7 69 95 30 33", "+33769953033", { phone: true }), false);
});
