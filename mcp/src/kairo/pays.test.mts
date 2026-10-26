import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { resolveCountry } from "./pays.js";

describe("resolveCountry", () => {
  it("résout la Suisse depuis le FR, l'EN, l'allemand ou le code ISO, insensible à la casse", () => {
    for (const input of ["Suisse", "SUISSE", "Switzerland", "Schweiz", "CH", "ch", "CHE"]) {
      const country = resolveCountry(input);
      assert.ok(country, `« ${input} » devrait être reconnu`);
      assert.equal(country?.name, "Suisse");
    }
  });

  it("rend null pour une entrée non reconnue (repli sur l'ilike actuel)", () => {
    assert.equal(resolveCountry("Narnia"), null);
    assert.equal(resolveCountry("Zurich"), null); // une ville seule n'est pas un pays résolu
  });

  it("trouve les 5 formes réelles de Zurich, et le multi-villes avec Zurich", () => {
    const ch = resolveCountry("Switzerland");
    assert.ok(ch);
    const locations = [
      "Baar, Zug, Switzerland",
      "Zürich, ZH, CH",
      "Zurich, CH",
      "Zurich",
      "Switzerland, Zurich",
      "London, Paris, Wrocław, Zurich, Dubai",
    ];
    for (const loc of locations) {
      assert.ok(ch?.matches(loc), `« ${loc} » devrait matcher la Suisse`);
    }
  });

  it("n'attrape ni Prague (Czech) ni Clichy pour le pays Suisse / code CH", () => {
    const ch = resolveCountry("CH");
    assert.ok(ch);
    assert.ok(!ch?.matches("Prague, Czech Republic"));
    assert.ok(!ch?.matches("Clichy, France"));
  });

  it("Suisse / Switzerland / CH / Schweiz matchent exactement les mêmes lieux", () => {
    const locations = ["Baar, Zug, Switzerland", "Zürich, ZH, CH", "Prague, Czech Republic", "Clichy, France"];
    const results = ["suisse", "switzerland", "ch", "schweiz"].map((input) => {
      const country = resolveCountry(input);
      return locations.map((loc) => country?.matches(loc) ?? false);
    });
    for (const r of results) assert.deepEqual(r, results[0]);
  });

  it("reconnaît d'autres pays courants par leur ville principale", () => {
    assert.ok(resolveCountry("Royaume-Uni")?.matches("London, UK"));
    assert.ok(resolveCountry("Pays-Bas")?.matches("Amsterdam"));
    assert.ok(resolveCountry("Tchéquie")?.matches("Prague, Czech Republic"));
  });
});
