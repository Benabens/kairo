import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fixedClock } from "../../core/clock.js";
import { KairoError } from "../../core/errors.js";
import { PREP_CATALOGUE } from "../../kairo/generated/prep-catalogue.js";
import { bareClient, capDb, leakedCap, MILLENNIUM_ROUND, TODAY } from "../../testing/capacites-db.js";
import { testCtx } from "../../testing/context.js";
import resource from "../resources/preparation.js";
import tool from "./preparation-entretien.js";

const ctx = (db: SupabaseClient = capDb().client) => testCtx({ db, clock: fixedClock(TODAY) });

describe("outil preparation_entretien", () => {
  it("entreprise par alias déclaré : tours dans l'ordre du catalogue, chacun avec SA fiabilité", async () => {
    const out = await tool.run(ctx(), { entreprise: "Millennium Management LLC" });
    const sheet = PREP_CATALOGUE.companies.find((c) => c.key === "millennium");
    assert.equal(out.couverte, true);
    assert.equal(out.entreprise, "Millennium");
    assert.deepEqual(
      out.tours.map((t) => t.cle),
      sheet?.rounds.map((r) => r.slug),
    );
    for (const [i, t] of out.tours.entries()) {
      const r = sheet?.rounds[i];
      assert.equal(t.fiabilite, r?.reliability === "official" ? "officiel" : "retours de candidats");
      // Un fait non officiel n'est jamais rangé avec les faits officiels.
      assert.ok(t.faits_officiels.every((f) => f.fiabilite === "officiel"));
      assert.ok(t.retours_candidats.every((f) => f.fiabilite === "retours de candidats"));
    }
  });

  it("le texte rendu sépare tour officiel et tour non officiel, jamais fondus", async () => {
    const out = await tool.run(ctx(), { entreprise: "millennium" });
    const text = tool.render(out);
    const official = out.tours.filter((t) => t.fiabilite === "officiel").length;
    const unofficial = out.tours.length - official;
    assert.equal((text.match(/tour OFFICIEL/g) ?? []).length, official);
    assert.equal((text.match(/tour NON OFFICIEL/g) ?? []).length, unofficial);
  });

  it("état privé : le tour rattaché à un entretien du compte est « passé », son plan est relu sans coordonnées", async () => {
    const out = await tool.run(ctx(), { entreprise: "Millennium" });
    const passed = out.tours.find((t) => t.cle === MILLENNIUM_ROUND);
    assert.equal(passed?.passe_le, "2025-11-11");
    assert.ok(out.tours.filter((t) => t.cle !== MILLENNIUM_ROUND).every((t) => t.passe_le === null));
    assert.deepEqual(
      out.mon_plan?.lignes.map((l) => l.par_semaine),
      [2, 3],
    );
    assert.deepEqual(leakedCap(out), []);
  });

  it("filtre par tour ; entreprise hors catalogue : couverte false, liste des couvertes, rien d'inventé", async () => {
    const one = await tool.run(ctx(), { entreprise: "Millennium", tour: MILLENNIUM_ROUND.replace(/-/g, " ") });
    assert.deepEqual(
      one.tours.map((t) => t.cle),
      [MILLENNIUM_ROUND],
    );
    const none = await tool.run(ctx(), { entreprise: "Licorne SA" });
    assert.equal(none.couverte, false);
    assert.ok(none.entreprises_couvertes.includes("Millennium"));
    assert.match(tool.render(none), /n'a pas de fiche/);
  });

  it("base sans la 143 : le catalogue reste servi, sans état privé", async () => {
    const out = await tool.run(ctx(bareClient()), { entreprise: "Millennium" });
    assert.equal(out.couverte, true);
    assert.equal(out.mon_plan, null);
    assert.ok(out.tours.every((t) => t.passe_le === null));
  });

  it("ressource kairo://preparation/{entreprise} et complétion", async () => {
    const c = ctx();
    const [doc] = await resource.read(c, { entreprise: "Millennium" }, "kairo://preparation/Millennium");
    assert.match(JSON.stringify(doc), /# Préparation — Millennium/);
    await assert.rejects(resource.read(c, { entreprise: "Licorne" }, "kairo://preparation/Licorne"), (e) => e instanceof KairoError);
    assert.ok((await resource.complete?.entreprise?.(c, "mill", {}))?.includes("Millennium"));
  });
});
