import assert from "node:assert/strict";
import { test } from "node:test";
import { sentByHer } from "./confirm.ts";

test("son clic a été vu : l'état l'a dit, ou la marque laissée au clic est là (point 28)", () => {
  assert.equal(sentByHer("unconfirmed", false), true);
  assert.equal(sentByHer("review", true), true);
  // Le formulaire était relu (script réinjecté après une mise à jour) quand elle a envoyé.
  for (const state of ["reading", "resolving", "filling"] as const) assert.equal(sentByHer(state, true), true, state);
});

test("une adresse de confirmation sans clic vu ne prouve rien", () => {
  for (const state of ["review", "reading", "opening", "queued", "blocked", "interrupted"] as const) assert.equal(sentByHer(state, false), false, state);
  // Une marque, mais un remplissage qui n'en était pas là (bloqué, pas encore ouvert) : rien.
  for (const state of ["opening", "queued", "blocked"] as const) assert.equal(sentByHer(state, true), false, state);
});
