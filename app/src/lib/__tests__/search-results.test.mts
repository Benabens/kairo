/** ⌘K : les offres trouvées, meilleures notes d'abord ; une offre retirée ne passe jamais devant
 * une offre ouverte (elle descend dans son propre groupe, marquée). */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

const { splitRetired } = await import("../search");

const offer = (id: string, score: number | null) => ({ id, score, title: id, company: "X" });

describe("résultats de ⌘K", () => {
  it("les offres retirées passent sous les ouvertes, chaque groupe gardant son ordre", () => {
    const results = [offer("gs-retiree", 43), offer("ouverte-1", 40), offer("retiree-2", 20), offer("ouverte-2", null)];
    const { open, retired } = splitRetired(results, new Set(["gs-retiree", "retiree-2"]));
    assert.deepEqual(open.map((o) => o.id), ["ouverte-1", "ouverte-2"]);
    assert.deepEqual(retired.map((o) => o.id), ["gs-retiree", "retiree-2"]);
  });

  it("rien de retiré : tout reste ouvert", () => {
    const { open, retired } = splitRetired([offer("a", 90)], new Set());
    assert.deepEqual(open.map((o) => o.id), ["a"]);
    assert.deepEqual(retired, []);
  });
});
