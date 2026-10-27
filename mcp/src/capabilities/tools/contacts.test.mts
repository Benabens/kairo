import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fixedClock } from "../../core/clock.js";
import { bareClient, capDb, leakedCap, TODAY } from "../../testing/capacites-db.js";
import { testCtx } from "../../testing/context.js";
import tool from "./contacts.js";

const ctx = (db: SupabaseClient = capDb().client) => testCtx({ db, clock: fixedClock(TODAY) });

describe("outil contacts (Réseau, lecture seule)", () => {
  it("par entreprise : nom ou alias EXPLICITE de l'organisation, type de lien tel qu'enregistré", async () => {
    const out = await tool.run(ctx(), { entreprise: "Nova Trading" });
    assert.deepEqual(
      out.contacts.map((c) => c.nom),
      ["Alice Martin", "Ancienne de l'EPFL"],
    );
    assert.equal(out.contacts[0].organisations[0].lien, "y travaille");
    assert.equal(out.contacts[1].organisations[0].lien, "y a travaillé");
    // « Nova » seul n'est ni le nom ni un alias : aucune ressemblance.
    assert.equal((await tool.run(ctx(), { entreprise: "Nova" })).contacts.length, 0);
  });

  it("lien sans type = « à préciser », jamais lu comme « y travaille »", async () => {
    const out = await tool.run(ctx(), { entreprise: "Acme Corp" });
    assert.equal(out.contacts[0].nom, "Bob");
    assert.equal(out.contacts[0].organisations[0].lien, "lien à préciser");
  });

  it("jamais d'e-mail, de téléphone, de LinkedIn ni de résumé", async () => {
    const out = await tool.run(ctx(), {});
    assert.equal(out.contacts.length, 3);
    assert.deepEqual(leakedCap(out), []);
    assert.deepEqual(leakedCap(tool.render(out)), []);
    assert.deepEqual(Object.keys(out.contacts[0]).sort(), ["dernier_contact_le", "id", "intitule", "nom", "organisations"]);
  });

  it("recherche par mots ; Réseau illisible : disponible false", async () => {
    assert.deepEqual(
      (await tool.run(ctx(), { texte: "quant" })).contacts.map((c) => c.nom),
      ["Alice Martin"],
    );
    assert.equal((await tool.run(ctx(bareClient()), {})).disponible, false);
  });
});
