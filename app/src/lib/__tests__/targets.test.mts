/**
 * Les entreprises cibles d'un compte (brief de Ben du 21/10/2026, migration 175) : une liste
 * ordonnée, niveau 1 « rêve », niveau 2 « cible », que la personne compose elle-même — des
 * familles proposées qu'elle coche, ou un nom qu'elle tape. Rien n'est posé d'office. Une
 * entreprise se reconnaît par ses noms exacts (le sien, ceux du catalogue, ceux de son Réseau),
 * jamais par ressemblance.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const {
  FAMILIES,
  TARGETS_MAX,
  addTarget,
  isListed,
  moveTarget,
  parseTargets,
  removeTarget,
  savePayload,
  setTier,
  targetIndex,
  targetOf,
  targetsChanged,
  targetsFromPayload,
  toggleFirm,
} = await import("../targets");
const { orgNameKey } = await import("../reseau/capture");

type List = Parameters<typeof addTarget>[0];
const t = (company: string, tier: 1 | 2, ...names: string[]) => ({ company, tier, names: [company, ...names] });
const names = (list: List) => list.map((x) => `${x.tier}:${x.company}`);
const firm = (name: string) => FAMILIES.flatMap((f) => f.firms).find((f) => f.name === name)!;

describe("le catalogue proposé", () => {
  it("propose les familles du brief, banques d'abord, sans rien cocher", () => {
    assert.deepEqual(
      FAMILIES.map((f) => f.key),
      ["bank", "quant_trading", "hedge_fund", "big_tech", "ai_lab"],
    );
    const bank = FAMILIES[0].firms.map((f) => f.name);
    for (const name of ["Goldman Sachs", "Morgan Stanley", "JPMorgan"]) assert.ok(bank.includes(name), name);
    const quant = [...FAMILIES[1].firms, ...FAMILIES[2].firms].map((f) => f.name);
    for (const name of ["Jane Street", "Citadel", "Hudson River Trading", "Optiver", "Millennium", "Two Sigma", "XTX Markets"]) {
      assert.ok(quant.includes(name), name);
    }
  });

  it("calcule la même clé que le scraper pour chaque nom écrit au catalogue", () => {
    for (const f of FAMILIES.flatMap((family) => family.firms)) {
      assert.deepEqual(f.aliases.map(orgNameKey), f.keys, f.name);
    }
  });

  it("est la copie exacte du catalogue du scraper (témoin : scraper/tests/test_top_firms.py)", () => {
    const raw = JSON.parse(readFileSync(new URL("../fixtures/top-firms.json", import.meta.url), "utf8"));
    assert.equal(raw.families.length, FAMILIES.length);
  });
});

describe("composer sa liste", () => {
  it("ajoute un nom tapé en cible, et le nom du catalogue quand il en écrit un exact", () => {
    let list: List = [];
    ({ list } = addTarget(list, "  Ubisoft  "));
    ({ list } = addTarget(list, "goldman sachs", 1));
    ({ list } = addTarget(list, "JPMorganChase"));
    assert.deepEqual(names(list), ["1:Goldman Sachs", "2:Ubisoft", "2:JPMorgan"]);
  });

  it("refuse un doublon (même écrit autrement, ou un autre nom exact de la même firme), un nom vide ou trop long", () => {
    const list: List = [t("JPMorgan", 2)];
    assert.match(addTarget(list, "J.P. Morgan").error ?? "", /déjà dans ta liste/);
    assert.match(addTarget(list, "jpmorgan").error ?? "", /déjà dans ta liste/);
    assert.match(addTarget(list, "   ").error ?? "", /nom/);
    assert.match(addTarget(list, "x".repeat(121)).error ?? "", /120/);
    const full = Array.from({ length: TARGETS_MAX }, (_, i) => t(`Firme ${i}`, 2));
    assert.match(addTarget(full, "Optiver").error ?? "", /60/);
  });

  it("coche et décoche une firme proposée ; cochée, elle entre en cible", () => {
    let list = toggleFirm([], firm("Goldman Sachs"));
    assert.deepEqual(names(list), ["2:Goldman Sachs"]);
    assert.ok(isListed(list, firm("Goldman Sachs")));
    assert.ok(!isListed(list, firm("Morgan Stanley")));
    list = toggleFirm(setTier(list, "Goldman Sachs", 1), firm("Goldman Sachs"));
    assert.deepEqual(list, []);
    // Tapée sous un autre de ses noms exacts : elle est déjà cochée.
    assert.ok(isListed([t("JPMorganChase", 2)], firm("JPMorgan")));
  });

  it("garde les rêves en tête ; passer en rêve met en dernier des rêves", () => {
    let list: List = [t("Jane Street", 1), t("Optiver", 2), t("IMC", 2)];
    list = setTier(list, "IMC", 1);
    assert.deepEqual(names(list), ["1:Jane Street", "1:IMC", "2:Optiver"]);
    list = setTier(list, "Jane Street", 2);
    assert.deepEqual(names(list), ["1:IMC", "2:Optiver", "2:Jane Street"]);
  });

  it("déplace dans son niveau seulement", () => {
    let list: List = [t("A", 1), t("B", 1), t("C", 2), t("D", 2)];
    list = moveTarget(list, "B", -1);
    assert.deepEqual(names(list), ["1:B", "1:A", "2:C", "2:D"]);
    assert.deepEqual(moveTarget(list, "A", 1), list); // dernier des rêves : ne passe pas en cible
    assert.deepEqual(moveTarget(list, "C", -1), list);
    assert.deepEqual(names(moveTarget(list, "C", 1)), ["1:B", "1:A", "2:D", "2:C"]);
    assert.deepEqual(names(removeTarget(list, "a")), ["1:B", "2:C", "2:D"]);
  });

  it("enregistre la liste dans son ordre, les noms tels qu'écrits", () => {
    assert.deepEqual(savePayload([t("Jane Street", 1), t("Ubisoft", 2)]), [
      { company: "Jane Street", tier: 1 },
      { company: "Ubisoft", tier: 2 },
    ]);
  });

  it("ne relance le classement que si un nom ou un niveau change, pas l'ordre", () => {
    const before: List = [t("A", 1), t("B", 1), t("C", 2)];
    assert.equal(targetsChanged(before, moveTarget(before, "B", -1)), false);
    assert.equal(targetsChanged(before, setTier(before, "C", 1)), true);
    assert.equal(targetsChanged(before, removeTarget(before, "C")), true);
    assert.equal(targetsChanged(before, [t("a", 1), t("B", 1), t("C", 2)]), true); // dit dans la raison
  });
});

describe("la liste envoyée avec l'accueil", () => {
  it("garde ce qui est bien formé, dans l'ordre, sans doublon ni dépassement", () => {
    const raw = JSON.parse(
      JSON.stringify([
        { company: "Goldman Sachs", tier: 1 },
        { company: "goldman sachs", tier: 2 },
        { company: "Optiver", tier: 3 },
        { company: "", tier: 1 },
        { company: "Jane Street", tier: 2 },
        "Mistral AI",
      ]),
    );
    assert.deepEqual(names(targetsFromPayload(raw)), ["1:Goldman Sachs", "2:Jane Street"]);
    assert.deepEqual(targetsFromPayload("pas une liste"), []);
    const many = Array.from({ length: 70 }, (_, i) => ({ company: `Firme ${i}`, tier: 2 }));
    assert.equal(targetsFromPayload(many).length, TARGETS_MAX);
  });
});

describe("lire la liste en base", () => {
  it("rend les lignes bien formées de company_target_list, dans l'ordre, rêves d'abord", () => {
    const raw = [
      { id: "1", company: "Optiver", tier: 2, position: 0, names: ["Optiver"] },
      { id: "2", company: "Ma QRT", tier: 1, position: 1, names: ["Ma QRT", "Qube Research & Technologies"] },
      { id: "3", company: "", tier: 1, position: 2, names: [] },
      { id: "4", company: "X", tier: 3, position: 3, names: ["X"] },
      null,
    ];
    assert.deepEqual(parseTargets(raw), [t("Ma QRT", 1, "Qube Research & Technologies"), t("Optiver", 2)]);
    assert.deepEqual(parseTargets(null), []);
  });
});

describe("reconnaître l'entreprise d'une offre", () => {
  const index = targetIndex([t("Goldman Sachs", 1), t("JPMorgan", 2), t("Ma QRT", 1, "Qube Research & Technologies")]);

  it("par ses noms exacts : le sien, ceux du catalogue, ceux du Réseau", () => {
    assert.deepEqual(targetOf(index, "Goldman Sachs"), { company: "Goldman Sachs", tier: 1 });
    assert.deepEqual(targetOf(index, "JPMorganChase"), { company: "JPMorgan", tier: 2 });
    assert.deepEqual(targetOf(index, "Qube Research & Technologies"), { company: "Ma QRT", tier: 1 });
  });

  it("jamais par ressemblance", () => {
    for (const company of ["Goldman Sachs Asset Partners", "JPMorgan Asset Partners", "Qube Capital", ""]) {
      assert.equal(targetOf(index, company), null, company);
    }
  });
});
