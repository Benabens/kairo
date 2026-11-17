import { test } from "node:test";
import assert from "node:assert/strict";
import { itemState, pickNext, standing, type TrainingItem } from "../training/plan.ts";

const TODAY = "2026-11-16";

function item(key: string, over: Partial<TrainingItem> = {}): TrainingItem {
  return { key, space: "technique", source: "mine", companies: ["infosys"], skills: [], seenOn: "2026-10-27", last: null, ...over };
}
const seen = (dueOn: string, grade: 1 | 2 | 3 | 4, stability: number) => ({ on: "2026-11-01", grade, dueOn, memory: { stability, difficulty: 5 }, count: 1 });

test("état d'une question : nouvelle, à revoir, maîtrisée, faible", () => {
  assert.deepEqual(itemState(item("a"), TODAY), { due: false, fresh: true, level: "new" });
  assert.deepEqual(itemState(item("b", { last: seen("2026-11-16", 3, 4) }), TODAY), { due: true, fresh: false, level: "learning" });
  assert.deepEqual(itemState(item("c", { last: seen("2026-12-30", 4, 30) }), TODAY), { due: false, fresh: false, level: "mastered" });
  assert.deepEqual(itemState(item("d", { last: seen("2026-11-15", 1, 0.2) }), TODAY), { due: true, fresh: false, level: "weak" });
  assert.deepEqual(itemState(item("e", { last: seen("2026-11-20", 2, 3) }), TODAY), { due: false, fresh: false, level: "weak" });
});

test("la prochaine question : celle qui revient d'abord, la plus en retard en premier", () => {
  const items = [
    item("nouvelle"),
    item("demain", { last: seen("2026-11-17", 3, 5) }),
    item("hier", { last: seen("2026-11-15", 3, 5) }),
    item("il-y-a-5-jours", { last: seen("2026-11-11", 3, 5) }),
  ];
  assert.equal(pickNext(items, TODAY, {})?.item.key, "il-y-a-5-jours");
  assert.equal(pickNext(items, TODAY, { exclude: ["il-y-a-5-jours"] })?.item.key, "hier");
  assert.equal(pickNext(items, TODAY, { exclude: ["il-y-a-5-jours", "hier"] })?.item.key, "nouvelle");
});

test("sans question à revoir : mes questions nouvelles (la plus récente d'abord), puis celles vues en vrai", () => {
  const items = [
    item("catalogue", { source: "catalogue", companies: ["optiver"], seenOn: null }),
    item("vieille", { seenOn: "2026-09-01" }),
    item("recente", { seenOn: "2026-11-10" }),
  ];
  assert.deepEqual(
    [0, 1, 2].map((n) => pickNext(items, TODAY, { exclude: ["recente", "vieille"].slice(0, n) })?.item.key),
    ["recente", "vieille", "catalogue"],
  );
});

test("filtres : un espace et une entreprise ne laissent passer que leurs questions", () => {
  const items = [
    item("tech-infosys"),
    item("code-imc", { space: "code", companies: ["imc"] }),
    item("code-optiver-vu", { space: "code", source: "catalogue", companies: ["optiver", "imc"], seenOn: null }),
  ];
  assert.equal(pickNext(items, TODAY, { space: "code" })?.item.key, "code-imc");
  assert.equal(pickNext(items, TODAY, { space: "code", company: "optiver" })?.item.key, "code-optiver-vu");
  assert.equal(pickNext(items, TODAY, { space: "fit" }), null);
});

test("vues en vrai : les firmes visées passent avant les autres", () => {
  const items = [
    item("google", { space: "code", source: "catalogue", companies: ["google"], seenOn: null }),
    item("jane", { space: "code", source: "catalogue", companies: ["jane-street"], seenOn: null }),
  ];
  assert.equal(pickNext(items, TODAY, { targets: ["jane-street"] })?.item.key, "jane");
  assert.equal(pickNext(items, TODAY, {})?.item.key, "google");
});

test("où j'en suis : par espace et par compétence, avec le prochain jour de retour", () => {
  const items = [
    item("a", { skills: ["react"], last: seen("2026-11-16", 3, 4) }),
    item("b", { skills: ["react", "typescript"], last: seen("2026-12-30", 4, 30) }),
    item("c", { space: "code", skills: ["python"] }),
    item("d", { space: "fit", last: seen("2026-11-20", 1, 0.5) }),
    item("vu-en-vrai", { space: "code", source: "catalogue", seenOn: null }),
  ];
  const s = standing(items, TODAY);
  assert.deepEqual(s.total, { questions: 4, due: 1, new: 1, mastered: 1, weak: 1, learning: 1, nextDueOn: "2026-11-20" });
  assert.deepEqual(s.bySpace.technique, { questions: 2, due: 1, new: 0, mastered: 1, weak: 0, learning: 1, nextDueOn: "2026-12-30" });
  assert.deepEqual(s.bySpace.code, { questions: 1, due: 0, new: 1, mastered: 0, weak: 0, learning: 0, nextDueOn: null });
  assert.deepEqual(
    s.bySkill.map((k) => [k.skill, k.questions, k.mastered]),
    [
      ["react", 2, 1],
      ["python", 1, 0],
      ["typescript", 1, 1],
    ],
  );
});
