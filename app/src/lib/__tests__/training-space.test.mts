import { test } from "node:test";
import assert from "node:assert/strict";
import { spaceOf } from "../training/space.ts";

const q = (over: Partial<Parameters<typeof spaceOf>[0]>) =>
  spaceOf({ kind: "technical", format: null, title: "Question", oralPrompt: null, signature: null, starterCode: null, tests: null, ...over });

// Les mêmes cas que scraper/tests/test_training_db.py (règle SQL de la 221) : les deux disent pareil.
test("code : du matériau de code, ou un format de code, sauf une question orale", () => {
  assert.equal(q({ signature: "def f(a):" }), "code");
  assert.equal(q({ format: "LeetCode medium" }), "code");
  assert.equal(q({ format: "Implémenter un cache" }), "code");
  assert.equal(q({ tests: "assert f(1) == 2" }), "code");
  assert.equal(q({ format: "question orale", signature: "def f(a):" }), "technique");
  assert.equal(q({ format: "Lecture de code" }), "technique");
  assert.equal(q({ format: "barcode reader" }), "technique", "« code » en mot entier seulement");
});

test("fit : entretien comportemental, ou une question de motivation / de parcours", () => {
  assert.equal(q({ kind: "behavioral", title: "Ton dernier projet" }), "fit");
  assert.equal(q({ title: "Tell me about yourself" }), "fit");
  assert.equal(q({ title: "Pourquoi cette entreprise ?" }), "fit");
  assert.equal(q({ oralPrompt: "Raconte-moi une fois où tu as raté" }), "fit");
  assert.equal(q({ title: "Why do you want to join us?" }), "fit");
  assert.equal(q({ kind: "behavioral", signature: "def f():" }), "code", "le code passe d'abord");
});

test("technique sinon", () => {
  assert.equal(q({ title: "Différence entre processus et thread" }), "technique");
  assert.equal(q({ kind: "online_test", title: "Probabilité de deux six" }), "technique");
});
