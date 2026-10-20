import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createFakeClient } from "../testing/fake-supabase.js";
import { buildFixtures, IDS } from "../testing/fixtures.js";
import { run } from "./offre.js";

const TODAY = "2026-01-10";
function client() {
  return createFakeClient(buildFixtures(TODAY)) as unknown as SupabaseClient;
}

describe("outil offre", () => {
  it("rend le détail avec l'éligibilité (jamais un verdict inventé : lu tel quel en base)", async () => {
    const out = await run(client(), { id: IDS.eligibilityCase });
    assert.ok(out);
    assert.equal(out?.eligibilite?.verdict, "a_risque");
    assert.equal(out?.eligibilite?.points.length, 2);
    assert.ok(out?.eligibilite?.points.some((p) => p.niveau === "a_risque" && /visa|travail/i.test(p.exigence)));
  });

  it("une offre jamais analysée rend une éligibilité nulle, pas un faux verdict", async () => {
    const out = await run(client(), { id: IDS.googleStage });
    assert.equal(out?.eligibilite, null);
  });

  it("marque une offre retirée comme expirée, avec sa raison", async () => {
    const out = await run(client(), { id: IDS.expiredHighScore });
    assert.equal(out?.statut_annonce, "expiree");
    assert.equal(out?.expiration?.raison, "Absente du board de l'entreprise.");
  });

  it("rend null pour un id inconnu (l'appelant décide du message)", async () => {
    const out = await run(client(), { id: "00000000-0000-4000-8000-000000000000" });
    assert.equal(out, null);
  });
});
