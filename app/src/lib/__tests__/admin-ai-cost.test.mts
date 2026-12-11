/**
 * Administration › IA : dépense du mois face au plafond et sa projection, coût par usage, comptes les
 * plus coûteux (en perte), comptes au plafond, échecs du mois par catégorie. Valeurs écrites à la main.
 */
import { strict as assert } from "node:assert";
import { describe, it } from "node:test";

const ai = await import("../admin/ai-cost");

const sp = (s: string): string => s.replace(/[  ]/g, " ");
// Vendredi 11 décembre 2026 (mois de 31 jours : 20 jours restants).
const NOW = new Date(Date.UTC(2026, 11, 11, 9, 14));

describe("aiSpend : IA ce mois-ci, face au plafond", () => {
  it("18 $ dépensés, 1,40 $ par jour sur 7 jours → 46 $ en fin de mois, sous 50 $", () => {
    const s = ai.aiSpend({ spentUsd: 18, last7DaysUsd: 9.8 }, 50, NOW);
    assert.equal(Math.round(s.projectedUsd * 100) / 100, 46);
    assert.equal(s.tone, "ok");
    // En euros à l'écran (1 € = 1,1206 $) : 18 $ = 16 €, 50 $ = 45 €, 46 $ = 41 €.
    assert.equal(sp(s.value), "16 €");
    assert.equal(sp(s.of), "sur 45 €");
    assert.equal(sp(s.projection), "41 € en fin de mois, à ce rythme");
    // Le dollar au survol.
    assert.equal(sp(s.usdTitle), "18,00 $ sur 50,00 $ de plafond");
    assert.equal(sp(s.projectionTitle), "46,00 $ en fin de mois");
  });

  it("à 1,80 $ par jour → 54 $ : la projection dépasse, ton d'alerte", () => {
    const s = ai.aiSpend({ spentUsd: 18, last7DaysUsd: 12.6 }, 50, NOW);
    assert.equal(Math.round(s.projectedUsd * 100) / 100, 54);
    assert.equal(s.tone, "warn");
  });

  it("plafond atteint → rouge", () => {
    assert.equal(ai.aiSpend({ spentUsd: 50, last7DaysUsd: 0 }, 50, NOW).tone, "fail");
  });

  it("rien dépensé : 0 €, projection à 0 €", () => {
    const s = ai.aiSpend({ spentUsd: 0, last7DaysUsd: 0 }, 50, NOW);
    assert.equal(sp(s.value), "0 €");
    assert.equal(sp(s.projection), "0 € en fin de mois, à ce rythme");
    assert.equal(s.tone, "ok");
  });
});

describe("aiUsage : « Par usage », jamais le nom technique", () => {
  it("libellés humains, coût moyen par appel, le plus coûteux d'abord", () => {
    const rows = ai.aiUsage([
      { kind: "cv_sheet", calls: 4, cost_usd: 0.8 },
      { kind: "score", calls: 200, cost_usd: 6 },
    ]);
    assert.deepEqual(
      rows.map((r) => [r.label, r.calls, r.costUsd]),
      [
        ["Notation", 200, 6],
        ["Fiche du CV", 4, 0.8],
      ],
    );
    assert.equal(rows[0].avgUsd, 0.03);
  });

  it("deux noms inconnus (ou vides) tombent dans une seule ligne « Autre travail »", () => {
    const rows = ai.aiUsage([
      { kind: "nouveau_truc", calls: 1, cost_usd: 0.1 },
      { kind: null, calls: 2, cost_usd: 0.2 },
    ]);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].label, "Autre travail");
    assert.equal(rows[0].calls, 3);
    assert.equal(Math.round(rows[0].costUsd * 100) / 100, 0.3);
  });

  it("zéro appel : pas de coût moyen (pas de division par zéro)", () => {
    assert.equal(ai.aiUsage([{ kind: "score", calls: 0, cost_usd: 0 }])[0].avgUsd, null);
  });

  it("rien ce mois-ci : liste vide", () => {
    assert.deepEqual(ai.aiUsage(undefined), []);
  });
});

describe("costliest : « Les plus coûteux », cinq comptes et leur marge", () => {
  const top = [
    { user_id: "a", email: "a@x.fr", cost_usd: 11.21, revenue_cents: 900 },
    { user_id: "b", email: "b@x.fr", cost_usd: 4.48, revenue_cents: 900 },
    { user_id: "c", email: "c@x.fr", cost_usd: 3, revenue_cents: 0 },
    { user_id: "d", email: "d@x.fr", cost_usd: 2, revenue_cents: 900 },
    { user_id: "e", email: "e@x.fr", cost_usd: 1, revenue_cents: 900 },
    { user_id: "f", email: "f@x.fr", cost_usd: 0.5, revenue_cents: 900 },
  ];

  it("garde les cinq premiers", () => {
    assert.equal(ai.costliest({ ai: { cost_ratio_top: top } }).length, 5);
  });

  it("11,21 $ face à 9 € : 10 € de coût, marge −1 €, « en perte »", () => {
    const a = ai.costliest({ ai: { cost_ratio_top: top } })[0];
    assert.equal(a.costEurCents, 1000);
    assert.equal(a.marginCents, -100);
    assert.equal(a.state, "loss");
  });

  it("4,48 $ face à 9 € : 4 € de coût, marge +5 €, pas en perte", () => {
    const b = ai.costliest({ ai: { cost_ratio_top: top } })[1];
    assert.equal(b.costEurCents, 400);
    assert.equal(b.marginCents, 500);
    assert.equal(b.state, "ok");
  });

  it("un compte qui ne paie pas (offert) n'est pas « en perte » : il ne paie pas", () => {
    assert.equal(ai.costliest({ ai: { cost_ratio_top: top } })[2].state, "free");
  });

  it("vue d'ensemble sans la clé : liste vide", () => {
    assert.deepEqual(ai.costliest({}), []);
    assert.deepEqual(ai.costliest(null), []);
  });
});

describe("atCap : « Au plafond » par compte", () => {
  it("au plafond (≥ 100 %) puis proche (≥ 80 %), le plus haut d'abord ; en dessous : absent", () => {
    const rows = ai.atCap([
      { user_id: "a", email: "a@x.fr", cost_usd: 3.3, cap_usd: 4 },
      { user_id: "b", email: "b@x.fr", cost_usd: 4.1, cap_usd: 4 },
      { user_id: "c", email: "c@x.fr", cost_usd: 2, cap_usd: 4 },
      { user_id: "d", email: "d@x.fr", cost_usd: 1, cap_usd: 0 },
    ]);
    assert.deepEqual(
      rows.map((r) => [r.email, r.state]),
      [
        ["b@x.fr", "cap"],
        ["a@x.fr", "near"],
      ],
    );
    assert.equal(rows[1].share, 0.825);
  });

  it("personne : liste vide", () => {
    assert.deepEqual(ai.atCap([]), []);
  });
});

describe("failures : échecs du mois par catégorie, en mots", () => {
  it("libellés humains, la plus fréquente d'abord, catégorie inconnue = « Autre erreur »", () => {
    const f = ai.failures({ network: 2, cap: 5, bizarre: 1, unknown: 1 });
    assert.deepEqual(
      f.rows.map((r) => [r.label, r.count]),
      [
        ["Plafond atteint", 5],
        ["Réseau", 2],
        ["Autre erreur", 2],
      ],
    );
    assert.equal(f.total, 9);
  });

  it("aucun échec", () => {
    assert.deepEqual(ai.failures({}), { rows: [], total: 0 });
    assert.deepEqual(ai.failures(null), { rows: [], total: 0 });
  });
});

describe("readAiDetail : la 247", () => {
  it("base sans la 247 : null", () => {
    assert.equal(ai.readAiDetail(null), null);
  });
  it("lit les trois listes", () => {
    const d = ai.readAiDetail({ by_kind: [{ kind: "score", calls: 1, cost_usd: 1 }], failed_by_kind: { network: 1 }, at_cap: [] });
    assert.ok(d);
    assert.equal(d.byKind.length, 1);
    assert.deepEqual(d.failedByKind, { network: 1 });
    assert.deepEqual(d.atCap, []);
  });
});
