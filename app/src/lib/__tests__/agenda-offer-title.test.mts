import test from "node:test";
import assert from "node:assert/strict";
import { agendaOfferTitle } from "../agenda/offer-title.ts";

test("Aujourd'hui ne prend pas un objet d'accusé de réception pour le poste", () => {
  assert.equal(
    agendaOfferTitle("Thanks for applying to Exa 🚀", "Exa", "custom:email"),
    "Poste chez Exa — intitulé à confirmer",
  );
  assert.equal(agendaOfferTitle("Software Engineer", "Exa", "custom:email"), "Software Engineer");
  assert.equal(agendaOfferTitle("Thanks for applying", "Exa", "ats:greenhouse:exa"), "Thanks for applying");
});
