import { test } from "node:test";
import assert from "node:assert/strict";
import { buildBank, type BankInput } from "../questions/bank.ts";
import { EMPTY_FILTER, type InterviewRef, type QuestionSource } from "../questions/model.ts";
import type { RealQuestion } from "../training/real-questions.ts";
import { catalogueFor, sessionCards } from "../training/session.ts";

// Inventé : deux de mes questions (fit chez Globex, code chez Acme), deux vues en vrai (Optiver, Globex).
const oral: InterviewRef = { id: "i1", company: "Globex", kind: "technical", title: null, heldOn: "2026-11-02", language: null };
const oa: InterviewRef = { id: "i2", company: "Acme Capital", kind: "online_test", title: null, heldOn: "2026-10-20", language: "Python" };
const ex = (id: string, interviewId: string, title: string, more: Partial<QuestionSource> = {}): QuestionSource => ({
  id, interviewId, position: 0, title, difficulty: null, format: null, summary: null, statement: null,
  rules: [], pitfalls: [], toPractice: [], signature: null, starterCode: null, oralPrompt: null, tests: null, ...more,
});
const input: BankInput = {
  exercises: [ex("q-fit", "i1", "Tell me about yourself"), ex("q-code", "i2", "Clean the tape", { signature: "def clean(x):" })],
  interviews: [oral, oa],
  reviews: [],
  tagRows: [],
  answerCounts: {},
};
const src = { label: "Retour de candidat", url: "https://example.org/r", checkedOn: "2026-11-01", quote: "asked at the onsite" };
const real = (key: string, space: RealQuestion["space"], company: string, skills: string[]): RealQuestion => ({
  key, space, title: `Question ${key}`, summary: "Résumé.", skills, platform: null, seenAt: [{ company, source: src }],
});
const catalogue = [real("two-sum", "code", "Optiver", ["python"]), real("why-us", "fit", "Globex", [])];

test("le catalogue suit le filtre : espace, compétence, entreprise, recherche ; rien sur un filtre propre à mes entretiens", () => {
  assert.deepEqual(catalogueFor(catalogue, { ...EMPTY_FILTER, space: "code" }).map((q) => q.key), ["two-sum"]);
  assert.deepEqual(catalogueFor(catalogue, { ...EMPTY_FILTER, tag: "python" }).map((q) => q.key), ["two-sum"]);
  assert.deepEqual(catalogueFor(catalogue, { ...EMPTY_FILTER, company: "Globex SA" }).map((q) => q.key), ["why-us"]);
  assert.deepEqual(catalogueFor(catalogue, { ...EMPTY_FILTER, q: "two" }).map((q) => q.key), ["two-sum"]);
  assert.deepEqual(catalogueFor(catalogue, { ...EMPTY_FILTER, interview: "i1" }), []);
  assert.deepEqual(catalogueFor(catalogue, { ...EMPTY_FILTER, status: "mastered" }), []);
});

test("une séance : à revoir d'abord, puis mes questions (la plus récente), puis les vues en vrai, firmes visées d'abord", () => {
  const bank = buildBank({
    ...input,
    today: "2026-11-16",
    passages: [{ exerciseId: "q-code", realKey: null, grade: 2, reviewedOn: "2026-11-10", reviewedAt: "2026-11-10T09:00:00Z", stability: 1, difficulty: 6, dueOn: "2026-11-12" }],
  });
  const cards = sessionCards({ questions: bank, catalogue, passages: bankPassages(), today: "2026-11-16", targets: ["globex"], size: 10 });
  assert.deepEqual(
    cards.map((c) => [c.kind === "mine" ? c.question.id : c.real.key, c.reason]),
    [["q-code", "due"], ["q-fit", "new-mine"], ["why-us", "new-real"], ["two-sum", "new-real"]],
  );
  assert.equal(sessionCards({ questions: bank, catalogue, passages: bankPassages(), today: "2026-11-16", targets: [], size: 2 }).length, 2);
});

function bankPassages() {
  return [{ exerciseId: "q-code", realKey: null, grade: 2 as const, reviewedOn: "2026-11-10", reviewedAt: "2026-11-10T09:00:00Z", stability: 1, difficulty: 6, dueOn: "2026-11-12" }];
}
