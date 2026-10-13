/**
 * Accueil d'un nouveau compte — fonction pure, sans réseau : ce que le formulaire envoie
 * devient le profil enregistré. Ici, le choix de l'e-mail du jour : proposé dès l'accueil,
 * jamais coché à la place de la personne.
 * Lancer : `npm test`.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

const { parseOnboarding } = await import("../onboarding");
const { EMPTY_PROFILE } = await import("../data");

const input = {
  headline: "Stage en informatique, été 2027",
  keywords: ["python"],
  locations: ["Zurich"],
  studyLevel: "bsc",
  earliestStart: "",
  maxFullTimeMonths: "",
  workCountries: [],
  visaCountries: [],
  languages: [],
  alertEmail: false,
};

describe("parseOnboarding : l'e-mail du jour", () => {
  it("n'est pas demandé tant que la personne ne coche pas la case", () => {
    const got = parseOnboarding(input, EMPTY_PROFILE);
    assert.equal(got.ok, true);
    assert.equal(got.ok && got.profile.alertEmail, false);
  });

  it("est demandé quand elle la coche, au seuil par défaut", () => {
    const got = parseOnboarding({ ...input, alertEmail: true }, EMPTY_PROFILE);
    assert.equal(got.ok && got.profile.alertEmail, true);
    assert.equal(got.ok && got.profile.alertThreshold, EMPTY_PROFILE.alertThreshold);
  });

  it("un formulaire en erreur n'enregistre rien, case cochée ou non", () => {
    const got = parseOnboarding({ ...input, headline: "", alertEmail: true }, EMPTY_PROFILE);
    assert.equal(got.ok, false);
  });
});
