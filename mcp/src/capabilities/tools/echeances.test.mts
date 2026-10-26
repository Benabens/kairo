import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { todayIso } from "../../kairo/format.js";
import { testCtx } from "../../testing/context.js";
import { createFakeClient } from "../../testing/fake-supabase.js";
import { buildFixtures, IDS } from "../../testing/fixtures.js";
import tool from "./echeances.js";

const run = (db: SupabaseClient, args: Parameters<typeof tool.run>[1]) => tool.run(testCtx({ db }), args);

// `echeances.run` calcule lui-même « aujourd'hui » (todayIso()) : les fixtures doivent s'aligner dessus.
const TODAY = todayIso();
function client() {
  return createFakeClient(buildFixtures(TODAY)) as unknown as SupabaseClient;
}

describe("outil echeances", () => {
  it("fenêtre par défaut (14 jours) : exclut l'offre expirée, celle sans échéance et celle hors fenêtre", async () => {
    const out = await run(client(), {});
    const ids = out.echeances.map((e) => e.id);
    assert.ok(!ids.includes(IDS.expiredHighScore));
    assert.ok(!ids.includes(IDS.noDeadline));
    assert.ok(!ids.includes(IDS.acmeJob), "échéance à 20 jours, hors fenêtre de 14");
    assert.ok(ids.includes(IDS.googleStage));
  });

  it("jours_restants est cohérent et la liste est triée par échéance croissante", async () => {
    const out = await run(client(), { jours: 30 });
    for (let i = 1; i < out.echeances.length; i++) {
      assert.ok(out.echeances[i - 1].echeance <= out.echeances[i].echeance);
    }
    const google = out.echeances.find((e) => e.id === IDS.googleStage);
    assert.equal(google?.jours_restants, 5);
  });
});
