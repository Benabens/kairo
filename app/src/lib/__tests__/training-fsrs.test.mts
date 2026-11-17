import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { schedule, type Grade, type Memory } from "../training/fsrs.ts";

/** Vecteurs de référence générés par ts-fsrs 6.0.0 (voir `_source` dans le fichier). */
const VECTORS = JSON.parse(readFileSync(new URL("./fixtures/fsrs6-vectors.json", import.meta.url), "utf8")) as Record<
  string,
  { grade: Grade; on: string; stability: number; difficulty: number; interval: number }[]
>;

const close = (actual: number, expected: number, what: string) =>
  assert.ok(Math.abs(actual - expected) < 1e-6, `${what} : ${actual} au lieu de ${expected}`);

test("un premier passage « Bien » revient dans 3 jours (FSRS-6, paramètres par défaut)", () => {
  const next = schedule(null, 3, "2026-11-16");
  close(next.memory.stability, 2.3065, "stabilité");
  close(next.memory.difficulty, 2.11810397, "difficulté");
  assert.equal(next.intervalDays, 3);
  assert.equal(next.dueOn, "2026-11-19");
});

/** Rejoue une suite de passages comme le ferait un compte : chaque note part du passage précédent. */
function replay(steps: { grade: Grade; on: string }[]) {
  let prev: { on: string; memory: Memory } | null = null;
  return steps.map((s) => {
    const next = schedule(prev, s.grade, s.on);
    prev = { on: s.on, memory: next.memory };
    return next;
  });
}

for (const [name, steps] of Object.entries(VECTORS)) {
  if (name.startsWith("_")) continue;
  test(`suite « ${name} » : mêmes mémoires et mêmes intervalles que ts-fsrs`, () => {
    const got = replay(steps);
    steps.forEach((want, i) => {
      close(got[i].memory.stability, want.stability, `${name}[${i}] stabilité`);
      close(got[i].memory.difficulty, want.difficulty, `${name}[${i}] difficulté`);
      assert.equal(got[i].intervalDays, want.interval, `${name}[${i}] intervalle`);
    });
  });
}

test("une question ne s'éloigne jamais de plus d'un an, même toujours « Facile »", () => {
  const days = ["2026-01-01"];
  let prev: { on: string; memory: Memory } | null = null;
  let last = 0;
  for (let i = 0; i < 8; i++) {
    const on = days[days.length - 1];
    const next = schedule(prev, 4, on);
    prev = { on, memory: next.memory };
    days.push(next.dueOn);
    last = next.intervalDays;
  }
  assert.equal(last, 365);
});

test("un passage daté avant le précédent est refusé", () => {
  const first = schedule(null, 3, "2026-11-16");
  assert.throws(() => schedule({ on: "2026-11-16", memory: first.memory }, 3, "2026-11-15"), RangeError);
});
