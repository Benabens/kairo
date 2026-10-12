import assert from "node:assert/strict";
import { test } from "node:test";
import { advance, followerOf, queueView, startQueue, type QueuedRun } from "./queue.ts";

const BATCH = "33333333-3333-4333-8333-333333333333";
const run = (id: string, position: number, over: Partial<QueuedRun> = {}): QueuedRun => ({
  id,
  batchId: BATCH,
  position,
  job: { title: `Poste ${id}`, company: `Société ${id}` },
  ...over,
});

test("une file s'ouvre sur son premier remplissage, dans l'ordre du lot — pas sur celui que le serveur liste en premier", () => {
  const started = startQueue(BATCH, [run("c", 2), run("a", 0), run("b", 1)]);
  assert.equal(started?.first.id, "a");
  assert.deepEqual(started?.queue, { batchId: BATCH, total: 3, seen: ["a"] });
});

test("un lot sans remplissage vivant n'ouvre aucune file", () => {
  assert.equal(startQueue(BATCH, []), null);
  // Un remplissage d'un autre lot ne s'y glisse pas.
  assert.equal(startQueue(BATCH, [run("x", 0, { batchId: "44444444-4444-4444-8444-444444444444" })]), null);
});

test("la suivante est le premier remplissage encore vivant que la personne n'a pas eu devant elle", () => {
  const { queue } = startQueue(BATCH, [run("a", 0), run("b", 1), run("c", 2)])!;
  // « a » est envoyée : elle n'est plus vivante. « b » vient ensuite.
  assert.equal(followerOf(queue, "a", [run("b", 1), run("c", 2)])?.id, "b");
  // « a » passée sans être envoyée : elle vit encore, mais ne revient pas dans cette file.
  assert.equal(followerOf(queue, "a", [run("a", 0), run("b", 1), run("c", 2)])?.id, "b");
  const second = advance(queue, "b");
  assert.deepEqual(second.seen, ["a", "b"]);
  assert.equal(followerOf(second, "b", [run("a", 0), run("c", 2)])?.id, "c");
  // Plus rien : la file est finie.
  assert.equal(followerOf(advance(second, "c"), "c", [run("a", 0)]), null);
});

test("un second clic, ou un retour sur l'onglet d'avant, ramène la suivante déjà ouverte — jamais une de plus", () => {
  const { queue } = startQueue(BATCH, [run("a", 0), run("b", 1), run("c", 2)])!;
  const second = advance(queue, "b");
  const live = [run("a", 0), run("b", 1), run("c", 2)];
  // Depuis l'onglet de « a », la suivante reste « b » (déjà ouverte, encore vivante), pas « c ».
  assert.equal(followerOf(second, "a", live)?.id, "b");
  // « b » envoyée entre-temps : depuis « a », c'est « c » qui vient.
  assert.equal(followerOf(second, "a", [run("a", 0), run("c", 2)])?.id, "c");
  // Un remplissage étranger à la file n'a pas de suivante.
  assert.equal(followerOf(second, "z", live), null);
});

test("avancer deux fois sur le même remplissage ne le compte qu'une fois", () => {
  const { queue } = startQueue(BATCH, [run("a", 0), run("b", 1)])!;
  assert.deepEqual(advance(advance(queue, "b"), "b").seen, ["a", "b"]);
});

test("le panneau sait où on en est : rang, total, et qui vient ensuite", () => {
  const { queue } = startQueue(BATCH, [run("a", 0), run("b", 1), run("c", 2)])!;
  assert.deepEqual(queueView(queue, "a", [run("a", 0), run("b", 1), run("c", 2)]), {
    position: 1,
    total: 3,
    next: { title: "Poste b", company: "Société b" },
  });
  const last = advance(advance(queue, "b"), "c");
  assert.deepEqual(queueView(last, "c", [run("c", 2)]), { position: 3, total: 3, next: null });
});

test("un onglet dont le remplissage n'est pas de la file ne montre rien de la file", () => {
  const { queue } = startQueue(BATCH, [run("a", 0), run("b", 1)])!;
  assert.equal(queueView(queue, "z", [run("a", 0), run("b", 1)]), null);
  // « b » est dans le lot, mais pas encore ouverte par la file.
  assert.equal(queueView(queue, "b", [run("a", 0), run("b", 1)]), null);
  assert.equal(queueView(null, "a", []), null);
});

test("une file gardée qui ne se lit pas n'est pas une file", async () => {
  const { readQueue } = await import("./queue.ts");
  for (const stored of [undefined, null, "x", {}, { batchId: 3, total: 2, seen: [] }, { batchId: BATCH, total: 0, seen: [] }, { batchId: BATCH, total: 2, seen: [1] }, { batchId: "../../x", total: 2, seen: ["a"] }]) {
    assert.equal(readQueue(stored), null, JSON.stringify(stored));
  }
  assert.deepEqual(readQueue({ batchId: BATCH, total: 2, seen: ["a"] }), { batchId: BATCH, total: 2, seen: ["a"] });
});
