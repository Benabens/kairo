import { test } from "node:test";
import assert from "node:assert/strict";
import { parseAnswerInput, parseAttemptInput, parseExerciseInput, parseInterviewInput, parseResourceInput } from "../interviews/input.ts";

test("un entretien saisi : l'entreprise et la date suffisent, le reste est nettoyé", () => {
  assert.deepEqual(
    parseInterviewInput({ company: "  Acme   Capital ", heldOn: "2026-03-02", kind: "online_test", outcome: "pending",
      role: "", title: " Order Book ", platform: "CodeArena", language: "Python", durationMinutes: "90", notes: "  " }),
    { ok: true, value: { company: "Acme Capital", role: null, title: "Order Book", kind: "online_test", heldOn: "2026-03-02",
      platform: "CodeArena", language: "Python", durationMinutes: 90, outcome: "pending", notes: null } },
  );
});

test("un entretien sans entreprise, sans date ou d'une durée impossible est refusé, avec ce qu'il faut corriger", () => {
  assert.deepEqual(parseInterviewInput({ company: " ", heldOn: "02/03/2026", durationMinutes: "0", kind: "x", outcome: "pending" }), {
    ok: false,
    errors: { company: "Indique l'entreprise.", heldOn: "Choisis une date.", durationMinutes: "La durée va de 1 à 1 440 minutes." },
  });
  // Un type ou un résultat inconnus reprennent leur valeur par défaut, sans bloquer.
  const res = parseInterviewInput({ company: "Acme", heldOn: "2026-03-02", kind: "x", outcome: "y" });
  assert.equal(res.ok && res.value.kind, "technical");
  assert.equal(res.ok && res.value.outcome, "pending");
});

test("un exercice : un titre, des règles une par ligne, une difficulté connue", () => {
  assert.deepEqual(
    parseExerciseInput({ title: "Merge Books", difficulty: "hard", rules: "Garder l'ordre.\n\n  Pas de doublon. \n", pitfalls: "",
      toPractice: "Carnets vides.", format: "Implémentation", signature: "merge_books(bids, asks)", statement: "Fusionner.", summary: "",
      oralPrompt: "", timeLimitMinutes: "20", starterCode: "def merge_books(bids, asks):\n    pass\n\n\n" }),
    { ok: true, value: { title: "Merge Books", difficulty: "hard", format: "Implémentation", summary: null, statement: "Fusionner.",
      rules: ["Garder l'ordre.", "Pas de doublon."], pitfalls: [], toPractice: ["Carnets vides."], signature: "merge_books(bids, asks)",
      starterCode: "def merge_books(bids, asks):\n    pass\n", oralPrompt: null, timeLimitMinutes: 20 } },
  );
  assert.deepEqual(parseExerciseInput({ title: "", difficulty: "brutal" }), { ok: false, errors: { title: "Donne un titre à l'exercice." } });
});

test("une ressource est un lien web, une réponse a du code", () => {
  assert.deepEqual(parseResourceInput({ title: "Doc", url: " https://exemple.org/docs ", note: "" }),
    { ok: true, value: { title: "Doc", url: "https://exemple.org/docs", note: null } });
  assert.deepEqual(parseResourceInput({ title: "Doc", url: "javascript:alert(1)" }),
    { ok: false, errors: { url: "L'adresse doit commencer par https:// ou http://." } });
  assert.deepEqual(parseAnswerInput({ label: "", code: "   " }), { ok: false, errors: { code: "Colle le code de ta réponse." } });
  assert.deepEqual(parseAnswerInput({ label: "Rendu", code: "x = 1" }), { ok: true, value: { label: "Rendu", code: "x = 1", note: null } });
});

test("un essai garde son temps, son verdict et ses résultats tels que le moteur les a rendus, bornés", () => {
  const res = parseAttemptInput({
    startedAt: "2026-03-02T09:00:00.000Z", finishedAt: "2026-03-02T09:18:00.000Z", timeLimitSeconds: 1800,
    code: "x = 1", tests: "def test_a():\n    assert x == 1\n", status: "passed", output: "",
    results: [{ name: "test_a", status: "passed", message: null }, { name: 3, status: "?" }],
  });
  assert.deepEqual(res, { ok: true, value: {
    startedAt: "2026-03-02T09:00:00.000Z", finishedAt: "2026-03-02T09:18:00.000Z", elapsedSeconds: 1080, timeLimitSeconds: 1800,
    code: "x = 1", tests: "def test_a():\n    assert x == 1\n", status: "passed", passed: 1, failed: 0, output: null,
    results: [{ name: "test_a", status: "passed", message: null }],
  } });
  assert.equal(parseAttemptInput({ startedAt: "x", finishedAt: "y", code: "", status: "passed" }).ok, false);
});
