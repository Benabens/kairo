import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fixedClock } from "../../core/clock.js";
import { KairoError } from "../../core/errors.js";
import { InputRequiredSignal } from "../../core/interaction.js";
import { stableUuid } from "../../kairo/ecritures.js";
import { bareClient, CAP, CAP_SENTINELS, TODAY } from "../../testing/capacites-db.js";
import { envelope, modernMeta, TEST_USER, testAuth, testCtx, testEngine } from "../../testing/context.js";
import { APP_IDS } from "../../testing/fixtures.js";
import { app, rattacherDb as db, eventsOf, failInsertOnce, IV, iv, link, MLP } from "../../testing/rattacher-db.js";
import { NO, YES } from "../../testing/write-db.js";
import rattacher from "./rattacher-entretien.js";

describe("outil rattacher_entretien", () => {
  it("demande la confirmation avant d'écrire", async () => {
    const w = db();
    await assert.rejects(link(w, IV.past, MLP.app), (e) => e instanceof InputRequiredSignal);
    assert.equal(iv(w, IV.past).application_id, null);
    assert.equal(app(w, MLP.app).status, "applied");
    assert.equal(eventsOf(w, MLP.app).length, 1);
  });

  it("après le oui : le lien, l'étape datée, la carte recalculée comme dans l'app — et rien d'autre", async () => {
    const w = db();
    const before = { ...app(w, MLP.app) };
    const out = await link(w, IV.past, MLP.app, { confirmer: YES });
    assert.equal(out.statut, "rattache");
    assert.equal(iv(w, IV.past).application_id, MLP.app);
    const added = eventsOf(w, MLP.app).find((e) => e.step === "tech_interview");
    assert.ok(added);
    assert.equal(added.id, stableUuid(TEST_USER, "rattacher_entretien", IV.past, MLP.app, "technical", "2026-01-08"));
    assert.equal(added.occurred_at, "2026-01-08T12:00:00.000Z");
    assert.equal(added.note, "Entretien technique Python");
    assert.equal(added.source, "manual");
    const after = app(w, MLP.app);
    assert.equal(after.status, "interview");
    assert.equal(after.current_step, "tech_interview");
    assert.equal(after.next_action, "Attendre la suite, relancer le 18 janv.");
    assert.equal(after.next_action_date, "2026-01-18");
    assert.equal(after.next_due_at, "2026-01-18T00:00:00.000Z");
    // Ce que la personne a écrit et les dates de candidature restent : UPDATE étroit.
    for (const k of ["notes", "applied_at", "last_contact_at", "opportunity_id", "apply_status"]) assert.deepEqual(after[k], before[k], k);
    assert.equal(w.db.echeance.length, 0, "entretien passé : pas d'échéance");
    assert.equal(out.colonne_avant, "Candidaté");
    assert.equal(out.candidature.etape, "Entretien");
    assert.equal(out.etape_ajoutee, "Entretien technique du 2026-01-08");
    assert.match(out.message, /Candidaté → Entretien/);
    assert.match(out.message, /relancer le 18 janv\./);
    assert.ok(!JSON.stringify(out).includes(CAP_SENTINELS.interviewNotes), "aucune note brute ne sort");
  });

  it("un entretien à venir écrit aussi son échéance, et la prochaine action est l'entretien", async () => {
    const w = db();
    const out = await link(w, IV.upcoming, MLP.app, { confirmer: YES });
    assert.equal(out.echeance_ajoutee, true);
    assert.equal(w.db.echeance.length, 1);
    const e = w.db.echeance[0];
    assert.equal(e.kind, "interview");
    assert.equal(e.title, "Dernier tour");
    assert.equal(e.company, "Millennium Management");
    assert.equal(e.application_id, MLP.app);
    assert.equal(e.due_day, "2026-01-14");
    assert.match(String(e.source_key), /^event:/);
    assert.equal(app(w, MLP.app).next_action, "Dernier tour le 14 janv.");
    assert.match(out.message, /Échéance du 2026-01-14 ajoutée/);
  });

  it("rejouer : déjà rattaché, aucune question, rien d'écrit deux fois", async () => {
    const w = db();
    await link(w, IV.past, MLP.app, { confirmer: YES });
    const updated = app(w, MLP.app).updated_at;
    const again = await link(w, IV.past, MLP.app);
    assert.equal(again.statut, "deja_rattache");
    assert.equal(eventsOf(w, MLP.app).length, 2);
    assert.equal(app(w, MLP.app).updated_at, updated);
  });

  it("déjà rattaché SANS son étape (rattachement ancien) : propose de l'ajouter, puis l'ajoute", async () => {
    const w = db();
    // Fixture : l'entretien Acme est rattaché à sa candidature, sans étape dans la timeline.
    await assert.rejects(link(w, CAP.interviewAcme, APP_IDS.interview), (e) => e instanceof InputRequiredSignal);
    const out = await link(w, CAP.interviewAcme, APP_IDS.interview, { confirmer: YES });
    assert.equal(out.statut, "rattache");
    assert.match(out.message, /rattachement existant/);
    assert.equal(eventsOf(w, APP_IDS.interview).filter((e) => e.step === "tech_interview").length, 1);
    assert.equal(iv(w, CAP.interviewAcme).application_id, APP_IDS.interview);
    assert.equal((await link(w, CAP.interviewAcme, APP_IDS.interview)).statut, "deja_rattache");
  });

  it("une candidature refusée garde sa colonne ; l'étape entre seulement dans son historique", async () => {
    const w = db();
    const out = await link(w, IV.alias, CAP.appRefused, { confirmer: YES });
    assert.equal(out.statut, "rattache");
    assert.equal(app(w, CAP.appRefused).status, "rejected");
    assert.ok(eventsOf(w, CAP.appRefused).some((e) => e.step === "phone_screen"));
    assert.match(out.message, /carte restée en Refusé/);
  });

  it("changer de candidature, comme le formulaire de l'app : l'ancienne garde son historique", async () => {
    const w = db();
    await link(w, IV.alias, CAP.appTracked, { confirmer: YES });
    const kept = eventsOf(w, CAP.appTracked).length;
    const out = await link(w, IV.alias, CAP.appRefused, { confirmer: YES });
    assert.equal(out.statut, "rattache");
    assert.equal(out.ancienne_candidature?.id, CAP.appTracked);
    assert.equal(iv(w, IV.alias).application_id, CAP.appRefused);
    assert.equal(eventsOf(w, CAP.appTracked).length, kept);
    assert.match(out.message, /garde son historique/);
  });

  it("refus de la personne : rien n'est écrit", async () => {
    const w = db();
    const out = await link(w, IV.past, MLP.app, { confirmer: NO });
    assert.equal(out.statut, "refusee");
    assert.equal(iv(w, IV.past).application_id, null);
    assert.equal(app(w, MLP.app).status, "applied");
    assert.equal(eventsOf(w, MLP.app).length, 1);
  });

  it("paywall, entretien ou candidature inconnus, candidature mise de côté : erreurs typées, rien d'écrit", async () => {
    const p = db({ access: false });
    await assert.rejects(link(p, IV.past, MLP.app, { confirmer: YES }), (e) => e instanceof KairoError && e.code === "abonnement_requis");
    assert.equal(iv(p, IV.past).application_id, null);
    const w = db();
    const unknown = "00000000-0000-4000-8000-000000000000";
    await assert.rejects(link(w, unknown, MLP.app), (e) => e instanceof KairoError && e.code === "introuvable");
    await assert.rejects(link(w, IV.past, unknown), (e) => e instanceof KairoError && e.code === "introuvable");
    app(w, MLP.app).status = "ignored";
    await assert.rejects(link(w, IV.past, MLP.app, { confirmer: YES }), (e) => e instanceof KairoError && e.code === "entree_invalide");
    assert.equal(iv(w, IV.past).application_id, null);
  });

  it("carte modifiée ailleurs entre la lecture et l'écriture : conflit dit en clair, un nouvel appel termine", async () => {
    let bump = true;
    const w = db({
      onAccessCheck: (d) => {
        const r = d.application.find((a) => a.id === MLP.app);
        if (r && bump) r.updated_at = "2099-01-01T00:00:00Z";
        bump = false;
      },
    });
    await assert.rejects(
      link(w, IV.past, MLP.app, { confirmer: YES }),
      (e) => e instanceof KairoError && e.code === "conflit" && /relance le rattachement/.test(e.message),
    );
    assert.equal(eventsOf(w, MLP.app).length, 1, "aucune étape");
    const out = await link(w, IV.past, MLP.app, { confirmer: YES });
    assert.equal(out.statut, "rattache");
    assert.equal(app(w, MLP.app).status, "interview");
    assert.equal(eventsOf(w, MLP.app).length, 2);
  });

  it("dossier en préparation : sans dossier en base, calcul de l'app ; avec un dossier dont la carte dépend, renvoi vers l'app", async () => {
    const w = db();
    Object.assign(app(w, MLP.app), { apply_status: "approved", status: "rejected" });
    const out = await link(w, IV.past, MLP.app, { confirmer: YES });
    assert.equal(out.statut, "rattache", "apply_status sans dossier : l'app lit « aucun dossier »");
    const d = db();
    Object.assign(app(d, MLP.app), { apply_status: "approved", status: "rejected", dossier: { fields: [CAP_SENTINELS.interviewNotes] } });
    const refused = await link(d, IV.past, MLP.app);
    assert.equal(refused.statut, "dossier_en_preparation");
    assert.equal(iv(d, IV.past).application_id, null);
    assert.equal(eventsOf(d, MLP.app).length, 1);
    assert.ok(!JSON.stringify(refused).includes(CAP_SENTINELS.interviewNotes));
  });

  it("panne sur l'échéance puis sur l'étape : chaque nouvel appel termine, rien en double", async () => {
    const w = db();
    failInsertOnce(w, "echeance");
    await assert.rejects(link(w, IV.upcoming, MLP.app, { confirmer: YES }));
    assert.equal(iv(w, IV.upcoming).application_id, MLP.app, "le lien s'écrit en premier, comme l'app");
    assert.equal(w.db.echeance.length, 0);
    failInsertOnce(w, "application_event");
    await assert.rejects(link(w, IV.upcoming, MLP.app, { confirmer: YES }));
    assert.equal(w.db.echeance.length, 1);
    const out = await link(w, IV.upcoming, MLP.app, { confirmer: YES });
    assert.equal(out.statut, "rattache");
    assert.equal(w.db.echeance.length, 1);
    assert.equal(eventsOf(w, MLP.app).filter((e) => e.step === "final_round").length, 1);
    assert.equal((await link(w, IV.upcoming, MLP.app)).statut, "deja_rattache");
  });

  it("base sans la page Entretiens (142) : indisponible", async () => {
    const bare = testCtx({ db: bareClient(), clock: fixedClock(TODAY) });
    await assert.rejects(
      rattacher.run(bare, { entretien_id: IV.past, candidature_id: MLP.app }),
      (e) => e instanceof KairoError && e.code === "indisponible",
    );
  });

  it("par le moteur (MRTR 2026-07-28) : question d'abord, écriture à la réponse, requestState à usage unique", async () => {
    const engine = await testEngine({ clock: fixedClock(TODAY) });
    const w = db();
    const auth = testAuth(w.client);
    const params = {
      name: "rattacher_entretien",
      arguments: { entretien_id: IV.past, candidature_id: MLP.app },
      _meta: modernMeta({ elicitation: { form: {} } }),
    };
    const first = await engine.handle(envelope("tools/call", params, { auth }));
    assert.equal(first.resultType, "input_required");
    assert.equal(iv(w, IV.past).application_id, null);
    const retry = { ...params, requestState: first.requestState, inputResponses: { confirmer: YES } };
    const second = await engine.handle(envelope("tools/call", retry, { auth }));
    assert.equal(second.resultType, "complete");
    assert.equal((second.structuredContent as Record<string, unknown>).statut, "rattache");
    await assert.rejects(engine.handle(envelope("tools/call", retry, { auth })), (e: { code: number }) => e.code === -32602);
    assert.equal(eventsOf(w, MLP.app).length, 2);
  });

  it("annotations : recalcule la carte (destructif), rejouable", () => {
    assert.deepEqual(rattacher.annotations, { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false });
  });
});
