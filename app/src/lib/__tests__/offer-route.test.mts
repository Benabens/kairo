/** L'adresse d'une offre (/offres/<id>) et ce que fait un clic dessus : la fiche par-dessus
 * l'écran (clic simple), ou la page complète dans un nouvel onglet (Cmd/Ctrl, molette…). */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

const R = await import("../offer-route");

describe("adresse d'une offre", () => {
  it("chaque offre a sa page, et l'adresse se relit", () => {
    assert.equal(R.offerHref("52e5106b-b33a-411b-9f2d-b49132854983"), "/offres/52e5106b-b33a-411b-9f2d-b49132854983");
    assert.equal(R.offerIdFromPath("/offres/52e5106b-b33a-411b-9f2d-b49132854983"), "52e5106b-b33a-411b-9f2d-b49132854983");
    assert.equal(R.offerIdFromPath("/offres/op-041/"), "op-041");
    assert.equal(R.offerIdFromPath("/offres/"), null);
    assert.equal(R.offerIdFromPath("/offres/a/b"), null);
    assert.equal(R.offerIdFromPath("/inbox"), null);
  });

  it("un identifiant d'offre a la forme d'un UUID (ou d'une offre de démonstration)", () => {
    assert.equal(R.isOfferId("52e5106b-b33a-411b-9f2d-b49132854983"), true);
    assert.equal(R.isOfferId("op-041"), true);
    assert.equal(R.isOfferId("../reglages"), false);
    assert.equal(R.isOfferId(""), false);
    assert.equal(R.isOfferId("x".repeat(80)), false);
  });
});

describe("clic sur une offre", () => {
  const click = { button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false };
  it("clic simple : la fiche par-dessus l'écran", () => {
    assert.equal(R.opensElsewhere(click), false);
  });
  it("Cmd, Ctrl, Maj, Alt ou un autre bouton : le navigateur ouvre la page complète", () => {
    assert.equal(R.opensElsewhere({ ...click, metaKey: true }), true);
    assert.equal(R.opensElsewhere({ ...click, ctrlKey: true }), true);
    assert.equal(R.opensElsewhere({ ...click, shiftKey: true }), true);
    assert.equal(R.opensElsewhere({ ...click, altKey: true }), true);
    assert.equal(R.opensElsewhere({ ...click, button: 1 }), true);
  });
});
