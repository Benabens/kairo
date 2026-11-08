import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { testCtx } from "../../testing/context.js";
import { createFakeClient } from "../../testing/fake-supabase.js";
import { buildFixtures, IDS } from "../../testing/fixtures.js";
import tool from "./meilleures-offres.js";

const run = (db: SupabaseClient, args: Parameters<typeof tool.run>[1]) => tool.run(testCtx({ db }), args);
const humanText = tool.render;

const TODAY = "2026-01-10";
function client() {
  return createFakeClient(buildFixtures(TODAY)) as unknown as SupabaseClient;
}

describe("outil meilleures_offres", () => {
  it("exclut les offres ignorées par défaut et permet de les inclure explicitement", async () => {
    const normal = await run(client(), { score_min: 0 });
    assert.ok(!normal.offres.some((o) => o.id === IDS.dropped));
    const avecIgnorees = await run(client(), { score_min: 0, inclure_ignorees: true });
    assert.ok(avecIgnorees.offres.some((o) => o.id === IDS.dropped));
  });

  it("rend les offres pertinentes triées par score, avec un total cohérent", async () => {
    const out = await run(client(), {});
    assert.equal(out.total_renvoye, out.offres.length);
    assert.deepEqual(out.offres.map((o) => o.id).slice(0, 2), [IDS.googleStage, IDS.eligibilityCase]);
  });

  it("résout un type en français ou en anglais", async () => {
    const fr = await run(client(), { type: "stage" });
    const en = await run(client(), { type: "internship" });
    assert.deepEqual(fr.offres.map((o) => o.id).sort(), en.offres.map((o) => o.id).sort());
    assert.ok(fr.offres.map((o) => o.id).includes(IDS.googleStage));
  });

  it("refuse un type inconnu avec un message clair", async () => {
    await assert.rejects(run(client(), { type: "licorne" }), /Type d'offre inconnu/);
  });

  it("le texte rendu au modèle porte l'id de chaque offre en fin de ligne (pour enchaîner), jamais ailleurs", async () => {
    const out = await run(client(), {});
    const text = humanText(out);
    const line = text.split("\n").find((l) => l.includes("Google")) ?? "";
    assert.ok(line.endsWith(` · id ${IDS.googleStage}`), line);
    assert.equal(line.indexOf(IDS.googleStage), line.length - IDS.googleStage.length);
  });
});
