import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { testCtx } from "../../testing/context.js";
import { createFakeClient } from "../../testing/fake-supabase.js";
import { buildFixtures, IDS } from "../../testing/fixtures.js";
import tool from "./chercher.js";

const run = (db: SupabaseClient, args: Parameters<typeof tool.run>[1]) => tool.run(testCtx({ db }), args);

const TODAY = "2026-01-10";
function client() {
  return createFakeClient(buildFixtures(TODAY)) as unknown as SupabaseClient;
}

describe("outil chercher", () => {
  it("trouve par entreprise", async () => {
    const out = await run(client(), { texte: "acme" });
    assert.deepEqual(
      out.resultats.map((r) => r.id),
      [IDS.acmeJob],
    );
  });

  it("trouve par titre, même une offre écartée ou expirée (⌘K voit tout le catalogue)", async () => {
    const out = await run(client(), { texte: "platform" });
    assert.deepEqual(
      out.resultats.map((r) => r.id),
      [IDS.expiredHighScore],
    );
  });

  it("aucun résultat pour un texte qui ne matche rien", async () => {
    const out = await run(client(), { texte: "zzz_introuvable" });
    assert.deepEqual(out.resultats, []);
    assert.equal(out.total_renvoye, 0);
  });
});
