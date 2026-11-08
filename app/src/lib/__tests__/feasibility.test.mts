/**
 * Faisabilité côté app — fonctions pures : ce qu'un compte peut déclarer (pays, langues),
 * comment une saisie est nettoyée avant d'aller en base, et quel changement de profil
 * demande un recalcul du classement. Le barème lui-même est dans le scraper
 * (`scoring/feasibility.py`) ; ici on prouve que l'app parle le même vocabulaire.
 * Lancer : `npm test`.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const {
  COUNTRIES,
  LANGUAGES,
  WORK_GROUP,
  cleanLanguages,
  cleanPlaces,
  feasibilityChanged,
  languageLabel,
  placeLabel,
  withPlace,
} = await import("../feasibility");
const { STUDY_LEVELS } = await import("../types");

const scraper = (file: string) => readFileSync(new URL(`../../../../scraper/scoring/${file}`, import.meta.url), "utf8");
const base = { workCountries: ["EU", "CH"], visaCountries: ["US"], worldwide: false, languages: ["fr", "en"], studyLevel: "bsc" as const };

describe("ce qu'un compte peut déclarer", () => {
  it("le groupe UE + EEE, puis tous les pays par leur nom français", () => {
    assert.deepEqual(WORK_GROUP, { code: "EU", label: "Union européenne et EEE" });
    assert.equal(placeLabel("EU"), "Union européenne et EEE");
    assert.equal(placeLabel("CH"), "Suisse");
    assert.equal(placeLabel("GB"), "Royaume-Uni");
    assert.equal(placeLabel("HK"), "Hong Kong");
    assert.equal(COUNTRIES.length, 250);
    assert.ok(!COUNTRIES.some((c) => c.code === "EU"), "le groupe n'est pas un pays");
    assert.equal(languageLabel("de"), "allemand");
  });

  it("un code inconnu s'affiche tel quel : rien de saisi ailleurs n'est caché", () => {
    assert.equal(placeLabel("ZZ"), "ZZ");
    assert.equal(languageLabel("xx"), "xx");
  });

  it("toute langue que la lecture des annonces reconnaît peut être déclarée", () => {
    const block = /_LANGUAGE_LABEL = \{([^}]+)\}/.exec(scraper("feasibility.py"))?.[1] ?? "";
    const read = [...block.matchAll(/"([a-z]{2})":/g)].map((m) => m[1]);
    assert.ok(read.length >= 15, "table des langues introuvable dans feasibility.py");
    const offered = new Set(LANGUAGES.map((l) => l.code));
    assert.deepEqual(read.filter((code) => !offered.has(code)), []);
  });

  it("le niveau d'études de l'app est mot pour mot celui du barème", () => {
    const block = /^LEVELS = \{([^}]+)\}/m.exec(scraper("feasibility.py"))?.[1] ?? "";
    const levels = [...block.matchAll(/"([a-z_]+)":/g)].map((m) => m[1]);
    assert.deepEqual(levels, [...STUDY_LEVELS]);
  });
});

describe("saisie nettoyée avant la base (mêmes bornes que la migration 090)", () => {
  it("des codes, en majuscules pour les pays, sans doublon ; un nom n'est pas un code", () => {
    assert.deepEqual(cleanPlaces(["ch", "EU", "CH", " fr ", "Suisse", ""]), ["CH", "EU", "FR"]);
    assert.deepEqual(cleanLanguages(["FR", "en", "fr", "klingon"]), ["fr", "en"]);
  });

  it("ce qui est déjà en base n'est jamais retiré en silence par un enregistrement", () => {
    // Un profil posé en base peut porter un code que les listes de l'app ne proposent pas,
    // ou une autre écriture du groupe que le barème accepte (`feasibility._GROUPS`). Le
    // garder : il s'affiche tel quel et se retire comme un autre.
    assert.deepEqual(cleanPlaces(["UE", "CH", "ZZ"]), ["EU", "CH", "ZZ"]);
    assert.deepEqual(cleanPlaces(["EEE", "EEA", "EU"]), ["EU"]);
    assert.deepEqual(cleanLanguages(["fr", "xx", "gsw"]), ["fr", "xx", "gsw"]);
    assert.equal(placeLabel("ZZ"), "ZZ");
    assert.equal(feasibilityChanged({ ...base, workCountries: ["UE", "CH"] }, base), false);
  });

  it("80 pays et 30 langues au plus", () => {
    assert.equal(cleanPlaces(COUNTRIES.map((c) => c.code)).length, 80);
    assert.equal(cleanLanguages(LANGUAGES.map((l) => l.code)).length, 30);
  });
});

describe("un pays est dans une liste ou dans l'autre", () => {
  it("ajouté aux pays sans visa, il quitte les pays avec visa, et l'inverse", () => {
    assert.deepEqual(withPlace(base, "workCountries", "US"), { workCountries: ["EU", "CH", "US"], visaCountries: [] });
    assert.deepEqual(withPlace(base, "visaCountries", "CH"), { workCountries: ["EU"], visaCountries: ["US", "CH"] });
  });

  it("déjà présent ou inconnu : rien ne change", () => {
    assert.deepEqual(withPlace(base, "workCountries", "CH"), { workCountries: ["EU", "CH"], visaCountries: ["US"] });
    assert.deepEqual(withPlace(base, "visaCountries", "ZZ"), { workCountries: ["EU", "CH"], visaCountries: ["US"] });
  });
});

describe("feasibilityChanged : quand le classement est à recalculer", () => {
  it("pays, langues ou niveau modifiés", () => {
    assert.equal(feasibilityChanged(base, { ...base, workCountries: ["EU"] }), true);
    assert.equal(feasibilityChanged(base, { ...base, visaCountries: [] }), true);
    assert.equal(feasibilityChanged(base, { ...base, worldwide: true }), true);
    assert.equal(feasibilityChanged(base, { ...base, languages: ["fr", "en", "de"] }), true);
    assert.equal(feasibilityChanged(base, { ...base, studyLevel: "msc" }), true);
    assert.equal(feasibilityChanged(base, { ...base, studyLevel: null }), true);
  });

  it("même contenu dans un autre ordre : rien à recalculer (le barème trie)", () => {
    assert.equal(feasibilityChanged(base, { ...base }), false);
    assert.equal(feasibilityChanged(base, { ...base, workCountries: ["CH", "EU"], languages: ["en", "fr"] }), false);
  });
});
