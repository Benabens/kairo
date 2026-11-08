import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { testCtx } from "../../testing/context.js";
import { createFakeClient } from "../../testing/fake-supabase.js";
import { APP_IDS, buildFixtures } from "../../testing/fixtures.js";
import tool from "./suivi.js";

const run = (db: SupabaseClient, args: Parameters<typeof tool.run>[1]) => tool.run(testCtx({ db }), args);

const TODAY = "2026-01-10";
function client() {
  return createFakeClient(buildFixtures(TODAY)) as unknown as SupabaseClient;
}

describe("outil suivi", () => {
  it("pagine par curseur stable et n'expose les notes que sur demande", async () => {
    const first = await run(client(), { limite: 1 });
    assert.equal(first.candidatures.length, 1);
    assert.equal(first.candidatures[0]?.notes, undefined);
    assert.ok(first.curseur_suivant);
    const second = await run(client(), { limite: 1, curseur: first.curseur_suivant ?? undefined, inclure_notes: true });
    assert.notEqual(second.candidatures[0]?.id, first.candidatures[0]?.id);
    assert.ok("notes" in (second.candidatures[0] ?? {}));
  });

  it("exclut les candidatures ignorées et traduit le statut", async () => {
    const out = await run(client(), {});
    assert.ok(!out.candidatures.some((c) => c.id === APP_IDS.ignored));
    const interview = out.candidatures.find((c) => c.id === APP_IDS.interview);
    assert.equal(interview?.statut, "Entretien");
    assert.equal(interview?.offre?.entreprise, "Acme Corp");
  });

  it("dérive la réponse (oui/non/en attente) du statut, sans jamais l'inventer", async () => {
    const out = await run(client(), {});
    const interview = out.candidatures.find((c) => c.id === APP_IDS.interview);
    assert.equal(interview?.reponse, "en_attente");
  });

  it("une candidature dont l'offre est hors de portée rend une offre nulle, pas une exception", async () => {
    const out = await run(client(), {});
    const orphan = out.candidatures.find((c) => c.id === APP_IDS.orphan);
    assert.equal(orphan?.offre, null);
  });
});
