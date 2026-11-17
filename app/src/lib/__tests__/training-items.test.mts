import { test } from "node:test";
import assert from "node:assert/strict";
import { companyMatchKey, lastPassages, nextPassage, trainingDay, trainingItems, type ReviewRow } from "../training/items.ts";
import { REAL_QUESTIONS, validateRealQuestions, type RealQuestion } from "../training/real-questions.ts";

const review = (over: Partial<ReviewRow>): ReviewRow => ({
  exerciseId: null,
  realKey: null,
  grade: 3,
  reviewedOn: "2026-11-10",
  reviewedAt: "2026-11-10T09:00:00Z",
  stability: 2.3,
  difficulty: 2.1,
  dueOn: "2026-11-13",
  ...over,
});

test("le jour d'entraînement est celui de Lausanne, pas d'UTC", () => {
  // 23 h 30 UTC le 16/11 = 0 h 30 le 17/11 à Lausanne.
  assert.equal(trainingDay(new Date("2026-11-16T23:30:00Z")), "2026-11-17");
  assert.equal(trainingDay(new Date("2026-11-16T12:00:00Z")), "2026-11-16");
});

test("une même firme sous deux noms donne la même clé", () => {
  assert.equal(companyMatchKey("Jane Street Capital"), companyMatchKey("Jane Street"));
  assert.equal(companyMatchKey("IMC Trading"), "imc");
  assert.equal(companyMatchKey("Société Générale"), "societe generale");
  assert.notEqual(companyMatchKey("Two Sigma"), companyMatchKey("Sigma"));
  // Formes juridiques à points (« B.V. », « S.A. », « L.L.C. ») : retirées comme les autres.
  assert.equal(companyMatchKey("Optiver B.V."), "optiver");
  assert.equal(companyMatchKey("Flow Traders N.V."), "flow traders");
  assert.equal(companyMatchKey("Citadel Securities L.L.C."), "citadel");
});

test("le dernier passage d'une question fait son état, et on compte les passages", () => {
  const map = lastPassages([
    review({ exerciseId: "q1", grade: 1, reviewedOn: "2026-11-01", reviewedAt: "2026-11-01T09:00:00Z", dueOn: "2026-11-02" }),
    review({ exerciseId: "q1", grade: 4, reviewedOn: "2026-11-05", reviewedAt: "2026-11-05T09:00:00Z", dueOn: "2026-11-20", stability: 15 }),
    // Deux passages le même jour : le plus tard dans la journée l'emporte.
    review({ realKey: "lru-cache", grade: 2, reviewedOn: "2026-11-05", reviewedAt: "2026-11-05T10:00:00Z" }),
    review({ realKey: "lru-cache", grade: 3, reviewedOn: "2026-11-05", reviewedAt: "2026-11-05T18:00:00Z", dueOn: "2026-11-08" }),
  ]);
  assert.deepEqual(map.get("q1"), { on: "2026-11-05", grade: 4, dueOn: "2026-11-20", memory: { stability: 15, difficulty: 2.1 }, count: 2 });
  assert.equal(map.get("lru-cache")?.grade, 3);
  assert.equal(map.get("lru-cache")?.count, 2);
});

const REAL: RealQuestion[] = [
  {
    key: "lru-cache",
    space: "code",
    title: "Cache LRU",
    summary: "Concevoir un cache à capacité fixe qui évince l'élément le moins récemment utilisé.",
    skills: ["data-structures"],
    platform: { label: "LeetCode 146", url: "https://leetcode.com/problems/lru-cache/" },
    seenAt: [
      {
        company: "Jane Street",
        source: { label: "Retour de candidat", url: "https://www.example.org/post", checkedOn: "2026-11-16", quote: "asked LRU cache" },
      },
    ],
  },
];

test("mes questions et les questions vues en vrai deviennent des questions d'entraînement", () => {
  const items = trainingItems({
    exercises: [
      { id: "q1", interviewId: "i1", title: "Implement a queue with two stacks", format: "code", summary: null, statement: null, signature: null, space: "code" },
      { id: "q2", interviewId: "i1", title: "Tell me about yourself", format: "Question orale", summary: null, statement: null, signature: null, space: "fit" },
    ],
    interviews: [{ id: "i1", company: "Jane Street Capital", kind: "technical", heldOn: "2026-10-01", language: "Python" }],
    tagRows: [{ exerciseId: "q1", tag: "python", mode: "removed" }, { exerciseId: "q1", tag: "c++", mode: "added" }],
    reviews: [review({ realKey: "lru-cache" })],
    catalogue: REAL,
  });
  const q1 = items.find((i) => i.key === "q1")!;
  assert.equal(q1.source, "mine");
  assert.equal(q1.space, "code");
  assert.deepEqual(q1.companies, [companyMatchKey("Jane Street")]);
  assert.equal(q1.seenOn, "2026-10-01");
  assert.ok(q1.skills.includes("data-structures"), "proposée par les règles (« stacks », « queue »)");
  assert.ok(q1.skills.includes("c++"), "posée par la personne");
  assert.ok(!q1.skills.includes("python"), "retirée par la personne");
  assert.equal(q1.last, null);
  const real = items.find((i) => i.key === "lru-cache")!;
  assert.equal(real.source, "catalogue");
  assert.deepEqual(real.companies, [companyMatchKey("Jane Street")]);
  assert.equal(real.last?.grade, 3);
  // Un passage dont la question a disparu (exercice supprimé) ne crée pas de question.
  assert.equal(items.length, 3);
});

test("le catalogue vues en vrai refuse une source sans date, une citation trop longue et un doublon", () => {
  assert.deepEqual(validateRealQuestions(REAL), []);
  const longQuote = Array.from({ length: 30 }, (_, i) => `mot${i}`).join(" ");
  const bad: RealQuestion[] = [
    { ...REAL[0], seenAt: [{ company: "Optiver", source: { ...REAL[0].seenAt[0].source, checkedOn: "hier" } }] },
    { ...REAL[0], key: "Mauvaise Clé", seenAt: [{ company: "IMC", source: { ...REAL[0].seenAt[0].source, quote: longQuote } }] },
    { ...REAL[0], seenAt: [] },
  ];
  const errors = validateRealQuestions(bad);
  assert.ok(errors.some((e) => /date/.test(e)), errors.join("\n"));
  assert.ok(errors.some((e) => /25 mots/.test(e)), errors.join("\n"));
  assert.ok(errors.some((e) => /clé/.test(e)), errors.join("\n"));
  assert.ok(errors.some((e) => /deux fois/.test(e)), errors.join("\n"));
  assert.ok(errors.some((e) => /aucune firme/.test(e)), errors.join("\n"));
});

test("noter une question écrit le jour, l'écart depuis la dernière fois et le jour de retour", () => {
  const first = nextPassage(null, 3, "2026-11-16");
  assert.deepEqual(
    { on: first.reviewed_on, elapsed: first.elapsed_days, interval: first.interval_days, due: first.due_on },
    { on: "2026-11-16", elapsed: 0, interval: 3, due: "2026-11-19" },
  );
  const last = { on: "2026-11-16", grade: 3 as const, dueOn: first.due_on, memory: { stability: first.stability, difficulty: first.difficulty }, count: 1 };
  const again = nextPassage(last, 1, "2026-11-20");
  assert.equal(again.elapsed_days, 4);
  assert.ok(again.interval_days < first.interval_days + 4, "un raté revient vite");
});

test("le catalogue des questions vues en vrai est valide", () => {
  assert.deepEqual(validateRealQuestions(REAL_QUESTIONS, trainingDay()), []);
});
