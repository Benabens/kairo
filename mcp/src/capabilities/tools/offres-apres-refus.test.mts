import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fixedClock } from "../../core/clock.js";
import { KairoError } from "../../core/errors.js";
import { InputRequiredSignal } from "../../core/interaction.js";
import { CAP, capDb, leakedCap, TODAY } from "../../testing/capacites-db.js";
import { envelope, modernMeta, testAuth, testCtx, testEngine } from "../../testing/context.js";
import { IDS } from "../../testing/fixtures.js";
import { NO, YES } from "../../testing/write-db.js";
import tool from "./offres-apres-refus.js";
import write from "./recandidater-wishlist.js";

const ctx = (db: SupabaseClient = capDb().client, answers: Record<string, unknown> = {}) =>
  testCtx({ db, clock: fixedClock(TODAY), answers });

describe("outil offres_apres_refus (ex-recandidater, lecture)", () => {
  it("bornée : offres par entreprise et nombre d'entreprises, dit quand la liste est coupée", async () => {
    const one = await tool.run(ctx(), { offres_par_entreprise: 1 });
    assert.equal(one.entreprises[0].offres.length, 1);
    assert.equal(one.limite_atteinte, false);
    const tous = await tool.run(ctx(), {});
    assert.ok(tous.entreprises.every((e) => e.offres.length <= 3));
    assert.doesNotMatch(tool.render(tous), /limite. plus grand/);
  });

  it("entreprise qui a refusé : ses autres offres ouvertes, non suivies, 70+, alias du Réseau compris", async () => {
    const out = await tool.run(ctx(), {});
    assert.equal(out.entreprises.length, 1);
    const nova = out.entreprises[0];
    assert.equal(nova.entreprise, "Nova Trading");
    assert.deepEqual(nova.refus, [{ candidature_id: CAP.appRefused, titre: "Quant Trader Intern 2026", refuse_le: "2025-12-11" }]);
    // Ni la note 55, ni l'expirée, ni l'échéance passée, ni celle déjà suivie, ni celle refusée.
    assert.deepEqual(
      nova.offres.map((o) => o.id),
      [CAP.novaOpen, CAP.novaAlias],
    );
  });

  it("délai noté par la personne : trop tôt dit (jamais bloquant), note sans coordonnées", async () => {
    const out = await tool.run(ctx(), { entreprise: "nova trading bv" });
    assert.deepEqual(out.entreprises[0].delai, {
      mois: 6,
      note: "Dit par [adresse e-mail retirée]",
      possible_des: "2026-06-11",
      trop_tot: true,
    });
    assert.match(tool.render(out), /trop tôt, à signaler, pas bloquant/);
    assert.deepEqual(leakedCap(out), []);
  });

  it("seuil réglable, entreprise sans refus → rien ; rendu avec les ids d'offre", async () => {
    const low = await tool.run(ctx(), { note_min: 50 });
    assert.ok(low.entreprises[0].offres.some((o) => o.id === CAP.novaLow));
    const google = await tool.run(ctx(), { entreprise: "Google" });
    assert.equal(google.entreprises.length, 0);
    assert.deepEqual(google.autres_refus, ["Nova Trading"]);
    assert.match(tool.render(google), /Entreprises qui t'ont refusé : Nova Trading/);
    assert.match(tool.render(await tool.run(ctx(), {})), new RegExp(`id ${CAP.novaOpen}`));
  });

  it("base sans la 152 : même règle relue sur les offres du compte", async () => {
    const w = capDb();
    const noRpc = capDb(TODAY, {
      rpc: { company_open_offers: () => ({ error: { code: "PGRST202", message: "absente" } }) },
    });
    const a = await tool.run(ctx(w.client), {});
    const b = await tool.run(ctx(noRpc.client), {});
    assert.deepEqual(b.entreprises[0].offres.map((o) => o.id).sort(), a.entreprises[0].offres.map((o) => o.id).sort());
  });
});

describe("outil recandidater_wishlist (écriture confirmée)", () => {
  it("demande la confirmation (avec le délai trop tôt) avant toute écriture", async () => {
    const w = capDb();
    const before = w.db.application.length;
    await assert.rejects(write.run(ctx(w.client), { offre_ids: [CAP.novaOpen, CAP.novaAlias] }), (e) => {
      assert.ok(e instanceof InputRequiredSignal && e.key === "confirmer");
      return true;
    });
    assert.equal(w.db.application.length, before);
    assert.equal(w.db.activity.length, 0);
  });

  it("oui : un lot ajouté à la Wishlist, une ligne de timeline chacune ; rejeu sans doublon", async () => {
    const w = capDb();
    const before = w.db.application.length;
    const out = await write.run(ctx(w.client, { confirmer: YES }), { offre_ids: [CAP.novaOpen, CAP.novaAlias] });
    assert.equal(out.statut, "ajoutees");
    assert.equal(out.ajoutees.length, 2);
    assert.equal(w.db.application.length, before + 2);
    assert.ok(
      w.db.application
        .filter((a) => ([CAP.novaOpen, CAP.novaAlias] as string[]).includes(String(a.opportunity_id)))
        .every((a) => a.status === "saved"),
    );
    assert.equal(w.db.activity.length, 2);
    assert.match(String(w.db.activity[0].content), /recandidature après un refus/);
    const again = await write.run(ctx(w.client, { confirmer: YES }), { offre_ids: [CAP.novaOpen] });
    assert.equal(again.statut, "deja_suivies");
    assert.equal(w.db.application.length, before + 2);
  });

  it("refus : rien n'est écrit", async () => {
    const w = capDb();
    const before = w.db.application.length;
    const out = await write.run(ctx(w.client, { confirmer: NO }), { offre_ids: [CAP.novaOpen] });
    assert.equal(out.statut, "refusee");
    assert.equal(w.db.application.length, before);
  });

  it("offre d'une entreprise qui n'a pas refusé, inconnue ou retirée : refusée avant la question", async () => {
    const w = capDb();
    const code = (c: string) => (e: unknown) => e instanceof KairoError && e.code === c;
    await assert.rejects(write.run(ctx(w.client), { offre_ids: [IDS.googleStage] }), code("entree_invalide"));
    await assert.rejects(write.run(ctx(w.client), { offre_ids: ["c5000000-0000-4000-8000-0000000000ff"] }), code("introuvable"));
    await assert.rejects(write.run(ctx(w.client), { offre_ids: [CAP.novaExpired] }), code("entree_invalide"));
  });

  it("paywall : refusé avant la question, rien d'écrit", async () => {
    const w = capDb(TODAY, { access: false });
    await assert.rejects(
      write.run(ctx(w.client), { offre_ids: [CAP.novaOpen] }),
      (e) => e instanceof KairoError && e.code === "acces_inactif",
    );
  });

  it("par le moteur (MRTR 2026-07-28) : input_required puis écriture au retour", async () => {
    const engine = await testEngine();
    const w = capDb(new Date().toISOString().slice(0, 10));
    const auth = testAuth(w.client);
    const params = {
      name: "recandidater_wishlist",
      arguments: { offre_ids: [CAP.novaOpen] },
      _meta: modernMeta({ elicitation: { form: {} } }),
    };
    const first = await engine.handle(envelope("tools/call", params, { auth }));
    assert.equal(first.resultType, "input_required");
    const before = w.db.application.length;
    const second = await engine.handle(
      envelope("tools/call", { ...params, requestState: first.requestState, inputResponses: { confirmer: YES } }, { auth }),
    );
    assert.equal((second.structuredContent as Record<string, unknown>).statut, "ajoutees");
    assert.equal(w.db.application.length, before + 1);
  });

  it("annotations honnêtes : lecture seule d'un côté, écriture rejouable de l'autre", () => {
    assert.deepEqual(tool.annotations, { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false });
    assert.deepEqual(write.annotations, { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false });
  });
});
