import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildLanes,
  DEFAULT_PIPELINE_PREFS,
  landingIndex,
  limitOf,
  parsePipelinePrefs,
  wipState,
  withCollapsed,
  withLaneOpen,
  withLimit,
} from "../pipeline-board.ts";

type Card = { id: string; space: "stages" | "jobs" | "programmes"; score: number | null };
const card = (id: string, space: Card["space"], score: number | null = 80): Card => ({ id, space, score });

test("réglages : ce qui n'a pas la bonne forme est écarté, le reste est gardé", () => {
  assert.deepEqual(parsePipelinePrefs(null), DEFAULT_PIPELINE_PREFS);
  assert.deepEqual(parsePipelinePrefs("{}"), DEFAULT_PIPELINE_PREFS);
  assert.deepEqual(parsePipelinePrefs([1, 2]), DEFAULT_PIPELINE_PREFS);
  assert.deepEqual(
    parsePipelinePrefs({
      limits: { interview: 3, replied: null, saved: 0, applied: 2.5, offer: 100, rejected: 4, nimporte: 2 },
      collapsed: ["offer", "saved", "offer", "rejected", 7],
      lanes: "space",
      laneOpen: { "space:jobs": true, "tier:top": false, "space:mars": true, "tier:good": "oui", all: true },
      autre: "ignoré",
    }),
    {
      limits: { interview: 3, replied: null },
      collapsed: ["saved", "offer"], // dans l'ordre des colonnes, sans doublon
      lanes: "space",
      laneOpen: { "space:jobs": true, "tier:top": false },
    },
  );
  assert.equal(parsePipelinePrefs({ lanes: "diagonale" }).lanes, "none");
});

test("limite d'en-cours : celle de la personne, sinon celle par défaut, sinon aucune", () => {
  const none = DEFAULT_PIPELINE_PREFS;
  assert.equal(limitOf(none, "interview"), 4);
  assert.equal(limitOf(none, "replied"), 5);
  assert.equal(limitOf(none, "saved"), null);
  assert.equal(limitOf(none, "applied"), null);
  assert.equal(limitOf(none, "offer"), null);

  const set = withLimit(none, "saved", 10);
  assert.equal(limitOf(set, "saved"), 10);
  // Retirer la limite par défaut est un choix : il tient, la valeur par défaut ne revient pas.
  const removed = withLimit(set, "interview", null);
  assert.equal(limitOf(removed, "interview"), null);
  assert.deepEqual(parsePipelinePrefs(JSON.parse(JSON.stringify(removed))), removed);
  // Hors bornes : rien ne change.
  assert.equal(withLimit(none, "saved", 0), none);
  assert.equal(withLimit(none, "saved", 100), none);
  assert.equal(withLimit(none, "saved", 2.5), none);
});

test("état d'une limite : rien sans limite, ambre dès qu'elle est atteinte", () => {
  assert.equal(wipState(12, null), "none");
  assert.equal(wipState(3, 4), "under");
  assert.equal(wipState(4, 4), "reached");
  assert.equal(wipState(5, 4), "over");
  assert.equal(wipState(0, 1), "under");
});

test("colonnes repliées : dans l'ordre du tableau, repliables et dépliables", () => {
  const a = withCollapsed(DEFAULT_PIPELINE_PREFS, "offer", true);
  const b = withCollapsed(a, "saved", true);
  assert.deepEqual(b.collapsed, ["saved", "offer"]);
  assert.deepEqual(withCollapsed(b, "saved", true).collapsed, ["saved", "offer"]);
  assert.deepEqual(withCollapsed(b, "offer", false).collapsed, ["saved"]);
});

test("sans couloirs : un seul couloir, toutes les cartes, ouvert", () => {
  const cards = [card("a", "stages"), card("b", "stages")];
  assert.deepEqual(buildLanes("none", cards, "stages"), [{ id: "all", label: "", hint: null, cards, open: true }]);
});

test("couloirs par espace : ordre des espaces, vides absents, peu de cartes = replié sauf l'espace courant", () => {
  const cards = [
    card("s1", "stages"),
    card("j1", "jobs"), card("j2", "jobs"),
    card("p1", "programmes"), card("p2", "programmes"), card("p3", "programmes"),
  ];
  const lanes = buildLanes("space", cards, "stages");
  assert.deepEqual(lanes.map((l) => [l.id, l.label, l.cards.length, l.open]), [
    ["space:stages", "Stages", 1, true],        // une seule carte, mais c'est l'espace courant
    ["space:jobs", "Jobs", 2, false],           // peu de cartes : replié
    ["space:programmes", "Programmes", 3, true],
  ]);
  // Ouvert ou fermé à la main : le choix passe avant la règle.
  const chosen = buildLanes("space", cards, "stages", { "space:jobs": true, "space:programmes": false });
  assert.deepEqual(chosen.map((l) => l.open), [true, true, false]);
  // Un espace sans carte n'a pas de couloir.
  assert.deepEqual(buildLanes("space", [card("j1", "jobs")], "jobs").map((l) => l.id), ["space:jobs"]);
});

test("couloirs par espace : l'espace courant vide, c'est le plus fourni qui reste ouvert", () => {
  const cards = [card("j1", "jobs"), card("p1", "programmes"), card("p2", "programmes")];
  const lanes = buildLanes("space", cards, "stages");
  assert.deepEqual(lanes.map((l) => [l.id, l.open]), [["space:jobs", false], ["space:programmes", true]]);
});

test("couloirs par priorité : les paliers de note, du plus haut au plus bas, le premier toujours ouvert", () => {
  const cards = [card("a", "stages", 96), card("b", "stages", 85), card("c", "stages", 84), card("d", "stages", 83), card("e", "stages", null), card("f", "stages", 0)];
  const lanes = buildLanes("priority", cards, "stages");
  assert.deepEqual(lanes.map((l) => [l.id, l.hint, l.cards.map((c) => c.id), l.open]), [
    ["tier:top", "90+", ["a"], true],
    ["tier:great", "80-89", ["b", "c", "d"], true],
    ["tier:dropped", "0", ["f"], false],
    ["tier:unscored", "—", ["e"], false],
  ]);
});

test("couloirs : garder un couloir ouvert ne touche pas les autres", () => {
  const prefs = withLaneOpen(withLaneOpen(DEFAULT_PIPELINE_PREFS, "space:jobs", true), "tier:top", false);
  assert.deepEqual(prefs.laneOpen, { "space:jobs": true, "tier:top": false });
});

test("rang d'arrivée : là où le tableau rangera la carte, où que soit le pointeur", () => {
  const order = ["a", "b", "c", "d", "e"]; // ordre du tableau (note, puis date)
  assert.equal(landingIndex(order, ["a", "d"], "c"), 1);   // entre a et d
  assert.equal(landingIndex(order, ["d", "e"], "a"), 0);   // en tête
  assert.equal(landingIndex(order, ["a", "b"], "e"), 2);   // en queue
  assert.equal(landingIndex(order, [], "c"), 0);           // colonne vide
  assert.equal(landingIndex(order, ["a", "b"], "zz"), 2);  // carte inconnue : en queue, jamais d'erreur
});
