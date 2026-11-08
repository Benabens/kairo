import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { carriesMask, maskForModel, shown } from "./cv-mask.js";

const WITNESS = new URL("../../../scraper/tests/fixtures/cvjury/masks.json", import.meta.url);

test("les notes et les coordonnées sortent masquées comme pour le Jury (témoin partagé)", () => {
  const written = JSON.parse(readFileSync(WITNESS, "utf8")) as { cases: { text: string; masked: string }[] };
  assert.ok(written.cases.length >= 5);
  for (const c of written.cases) assert.equal(maskForModel(c.text), c.masked, c.text);
});

test("ce qu'un outil rend est masqué, en une ligne, et une marque ne se recopie pas", () => {
  assert.equal(
    shown("Coursework: Algorithms (5.5/6)\nJoignable au 06 12 34 56 78", 200),
    "Coursework: Algorithms ([note retirée]) Joignable au [coordonnée retirée]",
  );
  assert.ok(carriesMask("Algorithms ([note retirée])"));
  assert.ok(!carriesMask("Algorithms (5.5/6)"));
});
