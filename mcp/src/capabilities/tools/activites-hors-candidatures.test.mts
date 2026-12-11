import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fixedClock } from "../../core/clock.js";
import { bareClient, CAP, capDb, leakedCap, TODAY } from "../../testing/capacites-db.js";
import { testCtx } from "../../testing/context.js";
import { IDS } from "../../testing/fixtures.js";
import tool from "./activites-hors-candidatures.js";

const ctx = (db: SupabaseClient = capDb().client) => testCtx({ db, clock: fixedClock(TODAY) });

describe("outil activites_hors_candidatures (ex-leviers)", () => {
  it("par défaut : pas commencés et en cours, prochaine échéance d'abord, sans date à la fin", async () => {
    const out = await tool.run(ctx(), {});
    assert.deepEqual(
      out.leviers.map((l) => l.id),
      [CAP.levierCompet, CAP.levierProject],
    );
    const compet = out.leviers[0];
    assert.deepEqual(compet.prochaine_echeance, { jour: "2026-01-15", quoi: "Fin du round 2", jours_restants: 5 });
    assert.equal(compet.type, "Compétition");
    assert.equal(compet.statut, "en cours");
    assert.deepEqual(compet.offre, { id: IDS.googleStage, titre: "Software Engineering Intern", entreprise: "Google" });
    assert.equal(compet.sert_pour_candidatures, 1);
    assert.match(tool.render(out), /IMC Prosperity — Compétition, en cours · prochaine échéance jeu\. 2026-01-15 \(J-5\) : Fin du round 2/);
  });

  it("filtres statut / type ; lien non http jeté ; note sans coordonnées", async () => {
    const done = await tool.run(ctx(), { statut: "done" });
    assert.deepEqual(
      done.leviers.map((l) => l.id),
      [CAP.levierDone],
    );
    assert.equal((await tool.run(ctx(), { statut: "tous" })).leviers.length, 3);
    assert.deepEqual(
      (await tool.run(ctx(), { type: "project" })).leviers.map((l) => l.id),
      [CAP.levierProject],
    );
    const all = await tool.run(ctx(), { statut: "tous" });
    assert.equal(all.leviers.find((l) => l.id === CAP.levierProject)?.lien, null);
    assert.deepEqual(leakedCap(all), []);
  });

  it("page pas encore ouverte (185 absente) : disponible false", async () => {
    const out = await tool.run(ctx(bareClient()), {});
    assert.equal(out.disponible, false);
    assert.match(tool.render(out), /pas encore disponible/);
  });
});
