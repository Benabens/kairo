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

  // Décision de Ben du 15/11 : tout se passe (« Plus tard »), le niveau d'études compris.
  it("le niveau d'études se passe aussi ; un niveau inconnu est refusé", () => {
    const skipped = parseOnboarding({ ...input, headline: "", studyLevel: "", alertEmail: true }, EMPTY_PROFILE);
    assert.equal(skipped.ok && skipped.profile.studyLevel, null);
    assert.equal(parseOnboarding({ ...input, studyLevel: "postdoc" }, EMPTY_PROFILE).ok, false);
  });

  it("permet de compléter le reste plus tard", () => {
    const got = parseOnboarding({ ...input, headline: "", keywords: [], locations: [] }, EMPTY_PROFILE);
    assert.equal(got.ok, true);
  });

  it("tout passé : rien n'est exigé, niveau d'études vide, compte marqué accueilli", () => {
    const empty = { ...input, headline: "", keywords: [], locations: [], studyLevel: "" };
    const got = parseOnboarding(empty, EMPTY_PROFILE);
    assert.equal(got.ok, true);
    if (got.ok) {
      assert.equal(got.profile.studyLevel, null);
      assert.equal(got.profile.onboarded, true);
    }
  });
});
