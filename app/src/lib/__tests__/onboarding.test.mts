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

  it("seul le niveau d'études est requis ; un niveau absent n'enregistre rien", () => {
    const got = parseOnboarding({ ...input, headline: "", studyLevel: "", alertEmail: true }, EMPTY_PROFILE);
    assert.equal(got.ok, false);
  });

  it("permet de compléter le reste plus tard", () => {
    const got = parseOnboarding({ ...input, headline: "", keywords: [], locations: [] }, EMPTY_PROFILE);
    assert.equal(got.ok, true);
  });

  it("« Plus tard » passe sans rien exiger : niveau d'études vide, compte marqué accueilli", () => {
    const empty = { ...input, headline: "", keywords: [], locations: [], studyLevel: "" };
    const got = parseOnboarding(empty, EMPTY_PROFILE, { later: true });
    assert.equal(got.ok, true);
    if (got.ok) {
      assert.equal(got.profile.studyLevel, null);
      assert.equal(got.profile.onboarded, true);
    }
  });
});
