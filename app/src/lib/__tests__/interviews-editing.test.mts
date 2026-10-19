import { test } from "node:test";
import assert from "node:assert/strict";
import { indent, newline, outdent } from "../interviews/editing.ts";

test("Tab sans sélection insère quatre espaces au curseur", () => {
  assert.deepEqual(indent("x = 1", 0, 0), { from: 0, to: 0, text: "    ", selStart: 4, selEnd: 4 });
});

test("Tab sur plusieurs lignes les décale toutes, et la sélection les couvre encore", () => {
  const src = "def f():\nreturn 1\nreturn 2\n";
  // sélection du milieu de la ligne 2 au milieu de la ligne 3
  assert.deepEqual(indent(src, 11, 21), { from: 9, to: 26, text: "    return 1\n    return 2", selStart: 9, selEnd: 34 });
});

test("Maj+Tab retire jusqu'à quatre espaces au début de chaque ligne touchée", () => {
  const src = "    a\n  b\nc";
  assert.deepEqual(outdent(src, 0, src.length), { from: 0, to: 11, text: "a\nb\nc", selStart: 0, selEnd: 5 });
  assert.equal(outdent("x", 0, 0), null);
});

test("Entrée garde l'indentation, et l'augmente après deux-points", () => {
  assert.deepEqual(newline("    x = 1", 9), { from: 9, to: 9, text: "\n    ", selStart: 14, selEnd: 14 });
  assert.deepEqual(newline("def f(a):", 9), { from: 9, to: 9, text: "\n    ", selStart: 14, selEnd: 14 });
  assert.deepEqual(newline("    if a:  ", 11), { from: 11, to: 11, text: "\n        ", selStart: 20, selEnd: 20 });
});
