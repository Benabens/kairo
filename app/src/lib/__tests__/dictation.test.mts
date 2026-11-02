import { test } from "node:test";
import assert from "node:assert/strict";
import { appendDictation, NOTE_MAX } from "../reseau/dictation.ts";

test("note vocale : la phrase dictée s'ajoute au bout, une espace entre deux, jamais au-delà de la note", () => {
  assert.equal(appendDictation("", "Croisé Paul Martin au forum"), "Croisé Paul Martin au forum");
  assert.equal(appendDictation("Croisé Paul", "trader chez SocGen"), "Croisé Paul trader chez SocGen");
  assert.equal(appendDictation("Croisé Paul\n", " trader "), "Croisé Paul\ntrader");
  assert.equal(appendDictation("tapé à la main", "   "), "tapé à la main", "rien d'entendu : la note ne change pas");
  assert.equal(appendDictation("a".repeat(NOTE_MAX - 2), "bonjour").length, NOTE_MAX);
});
