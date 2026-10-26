import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  daysBetween,
  daysLabel,
  offerUrl,
  safeHttpUrl,
  salaryText,
  scoreTier,
  shortDate,
  textBlocks,
  todayIso,
  urgency,
} from "./client/format.js";

describe("format des vues", () => {
  it("palier de score (DESIGN.md) sans toucher au chiffre", () => {
    assert.deepEqual([95, 90, 89, 75, 74, 55, 54, 0].map(scoreTier), ["hi", "hi", "mid", "mid", "low", "low", "min", "min"]);
    assert.equal(scoreTier(null), "none");
  });

  it("lien de fiche seulement pour un vrai id ; annonce seulement en http(s)", () => {
    assert.equal(
      offerUrl("11111111-1111-4111-8111-111111111111"),
      "https://app.kairocareer.app/offres/11111111-1111-4111-8111-111111111111",
    );
    assert.equal(offerUrl("../../admin"), null);
    assert.equal(safeHttpUrl("javascript:alert(1)"), null);
    assert.equal(safeHttpUrl("data:text/html,x"), null);
    assert.equal(safeHttpUrl("pas une adresse"), null);
    assert.equal(safeHttpUrl("https://example.com/a b"), "https://example.com/a%20b");
  });

  it("dates : jours restants, urgence, fuseau de la personne", () => {
    assert.equal(daysBetween("2026-10-26", "2026-11-02"), 7);
    assert.deepEqual([-1, 0, 1, 5].map(daysLabel), ["Passée", "Aujourd'hui", "Demain", "J-5"]);
    assert.deepEqual([3, 4, 7, 8].map(urgency), ["danger", "warn", "warn", "calm"]);
    const late = new Date("2026-10-26T23:30:00Z");
    assert.equal(todayIso("UTC", late), "2026-10-26");
    assert.equal(todayIso("Europe/Zurich", late), "2026-10-27");
    assert.equal(shortDate("2026-11-02", "2026-10-26"), "2 nov.");
    assert.equal(shortDate("2027-01-15", "2026-10-26"), "15 janv. 2027");
  });

  it("rémunération et texte d'annonce découpé (jamais du HTML)", () => {
    assert.equal(salaryText({ min: 50000, max: 60000, devise: "EUR" }).replace(/\s/g, " "), "50 000 – 60 000 EUR");
    assert.deepEqual(textBlocks("Intro\nsuite\n\n- un\n• deux\nFin"), [
      { kind: "p", text: "Intro suite" },
      { kind: "ul", items: ["un", "deux"] },
      { kind: "p", text: "Fin" },
    ]);
  });
});
