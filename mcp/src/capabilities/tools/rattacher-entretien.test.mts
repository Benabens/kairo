import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fixedClock } from "../../core/clock.js";
import { KairoError } from "../../core/errors.js";
import { InputRequiredSignal } from "../../core/interaction.js";
import { stableUuid } from "../../kairo/ecritures.js";
import { bareClient, CAP, CAP_SENTINELS, capDb, TODAY } from "../../testing/capacites-db.js";
import { TEST_USER, testCtx } from "../../testing/context.js";
import type { WriteDb } from "../../testing/write-db.js";
import { NO, YES } from "../../testing/write-db.js";
import detacher from "./detacher-entretien.js";
import aRattacher from "./entretiens-a-rattacher.js";
import rattacher from "./rattacher-entretien.js";

// TODAY = 2026-01-10 ; l'horloge des tests est à midi UTC.
const IV = {
  past: "c7200000-0000-4000-8000-000000000001",
  upcoming: "c7200000-0000-4000-8000-000000000002",
  alias: "c7200000-0000-4000-8000-000000000003",
};
const MLP = { offer: "c5200000-0000-4000-8000-000000000001", app: "c6200000-0000-4000-8000-000000000001" };

function db(opts: Parameters<typeof capDb>[1] = {}): WriteDb {
  const w = capDb(TODAY, opts);
  w.db.echeance = [];
  w.db.my_opportunity.push({ ...w.db.my_opportunity[0], id: MLP.offer, title: "Quant Developer Intern", company: "Millennium Management" });
  w.db.application.push({
    id: MLP.app,
    opportunity_id: MLP.offer,
    status: "applied",
    applied_at: "2025-12-20",
    last_contact_at: "2025-12-20",
    next_action: "Relancer le 30 déc.",
    next_action_date: "2025-12-30",
    notes: CAP_SENTINELS.interviewNotes,
    next_due_at: null,
    apply_status: null,
    apply_error: null,
    current_step: "sent",
    updated_at: "2025-12-20T09:00:00Z",
  });
  w.db.application_event.push({
    id: "ev-sent",
    application_id: MLP.app,
    step: "sent",
    occurred_at: "2025-12-20T12:00:00Z",
    due_at: null,
    note: null,
    link: null,
    source: "manual",
    created_at: "2025-12-20T12:00:00Z",
  });
  const iv = (id: string, company: string, kind: string, held_on: string, title: string | null) => ({
    id,
    application_id: null,
    company,
    role: null,
    title,
    kind,
    held_on,
    platform: null,
    language: null,
    duration_minutes: null,
    outcome: "pending",
    notes: CAP_SENTINELS.interviewNotes,
    takeaways: null,
    prep_round_key: null,
  });
  w.db.interview.push(
    iv(IV.past, "Millennium Management", "technical", "2026-01-08", "Entretien technique Python"),
    iv(IV.upcoming, "Millennium Management", "final_round", "2026-01-14", null),
    iv(IV.alias, "Nova Trading BV", "phone_screen", "2026-01-09", null),
  );
  return w;
}

const ctx = (w: WriteDb, answers: Record<string, unknown> = {}) => testCtx({ db: w.client, answers, clock: fixedClock(TODAY) });
const link = (w: WriteDb, entretien_id: string, candidature_id: string, answers: Record<string, unknown> = {}) =>
  rattacher.run(ctx(w, answers), { entretien_id, candidature_id });
const app = (w: WriteDb, id: string) => w.db.application.find((a) => a.id === id) as Record<string, unknown>;
const iv = (w: WriteDb, id: string) => w.db.interview.find((a) => a.id === id) as Record<string, unknown>;
const eventsOf = (w: WriteDb, id: string) => w.db.application_event.filter((e) => e.application_id === id);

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

  it("une candidature refusée garde sa colonne ; l'étape entre seulement dans son historique", async () => {
    const w = db();
    const out = await link(w, IV.alias, CAP.appRefused, { confirmer: YES });
    assert.equal(out.statut, "rattache");
    assert.equal(app(w, CAP.appRefused).status, "rejected");
    assert.ok(eventsOf(w, CAP.appRefused).some((e) => e.step === "phone_screen"));
    assert.match(out.message, /carte restée en Refusé/);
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

  it("carte modifiée ailleurs entre la lecture et l'écriture : conflit, rien d'écrit", async () => {
    const w = db({
      onAccessCheck: (d) => {
        const r = d.application.find((a) => a.id === MLP.app);
        if (r) r.updated_at = "2099-01-01T00:00:00Z";
      },
    });
    await assert.rejects(link(w, IV.past, MLP.app, { confirmer: YES }), (e) => e instanceof KairoError && e.code === "conflit");
    assert.equal(iv(w, IV.past).application_id, null);
    assert.equal(eventsOf(w, MLP.app).length, 1);
  });

  it("dossier en préparation : renvoie vers la fiche de l'app, sans question ni écriture", async () => {
    const w = db();
    Object.assign(app(w, MLP.app), { apply_status: "approved", status: "rejected" });
    const out = await link(w, IV.past, MLP.app);
    assert.equal(out.statut, "dossier_en_preparation");
    assert.equal(iv(w, IV.past).application_id, null);
    assert.equal(eventsOf(w, MLP.app).length, 1);
  });

  it("panne après la carte : un nouvel appel termine, sans étape en double", async () => {
    const w = db();
    const real = w.client.from.bind(w.client);
    let failed = false;
    (w.client as { from: SupabaseClient["from"] }).from = ((table: string) => {
      const q = real(table);
      if (table !== "application_event" || failed) return q;
      return {
        ...q,
        insert: () => {
          failed = true;
          return Promise.resolve({ data: null, error: { code: "57014", message: "canceling statement due to statement timeout" } });
        },
      };
    }) as SupabaseClient["from"];
    await assert.rejects(link(w, IV.past, MLP.app, { confirmer: YES }));
    assert.equal(iv(w, IV.past).application_id, null, "le lien s'écrit en dernier");
    const out = await link(w, IV.past, MLP.app, { confirmer: YES });
    assert.equal(out.statut, "rattache");
    assert.equal(eventsOf(w, MLP.app).filter((e) => e.step === "tech_interview").length, 1);
    assert.equal(iv(w, IV.past).application_id, MLP.app);
    assert.equal(app(w, MLP.app).status, "interview");
  });

  it("annotations : recalcule la carte (destructif), rejouable", () => {
    assert.deepEqual(rattacher.annotations, { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false });
  });
});

describe("outil detacher_entretien", () => {
  const unlink = (w: WriteDb, entretien_id: string, answers: Record<string, unknown> = {}) =>
    detacher.run(ctx(w, answers), { entretien_id });

  it("retire le lien seul, comme l'app : parcours et colonne intacts", async () => {
    const w = db();
    await link(w, IV.past, MLP.app, { confirmer: YES });
    const card = { ...app(w, MLP.app) };
    await assert.rejects(unlink(w, IV.past), (e) => e instanceof InputRequiredSignal);
    const out = await unlink(w, IV.past, { confirmer: YES });
    assert.equal(out.statut, "detache");
    assert.equal(iv(w, IV.past).application_id, null);
    assert.deepEqual(app(w, MLP.app), card);
    assert.equal(eventsOf(w, MLP.app).length, 2);
    assert.equal(out.ancienne_candidature?.id, MLP.app);
    assert.match(out.message, /la carte reste en Entretien/);
  });

  it("déjà détaché : rien à faire ; refus : rien d'écrit ; paywall vérifié", async () => {
    const w = db();
    assert.equal((await unlink(w, IV.past)).statut, "deja_detache");
    assert.equal((await unlink(w, CAP.interviewAcme, { confirmer: NO })).statut, "refusee");
    assert.notEqual(iv(w, CAP.interviewAcme).application_id, null);
    const p = db({ access: false });
    await assert.rejects(
      unlink(p, CAP.interviewAcme, { confirmer: YES }),
      (e) => e instanceof KairoError && e.code === "abonnement_requis",
    );
  });
});

describe("outil entretiens_a_rattacher", () => {
  const list = (w: WriteDb, input: Record<string, unknown> = {}) => aRattacher.run(ctx(w), input);

  it("les entretiens sans candidature, avec les candidatures de la même entreprise (nom ou alias explicite)", async () => {
    const w = db();
    const out = await list(w);
    assert.equal(out.disponible, true);
    const ids = out.entretiens.map((e) => e.id);
    assert.ok(!ids.includes(CAP.interviewNova) && !ids.includes(CAP.interviewAcme), "déjà rattachés : absents");
    const past = out.entretiens.find((e) => e.id === IV.past);
    assert.deepEqual(
      past?.candidatures.map((c) => [c.candidature_id, c.raison]),
      [[MLP.app, "même nom"]],
    );
    const alias = out.entretiens.find((e) => e.id === IV.alias);
    assert.deepEqual(new Set(alias?.candidatures.map((c) => c.candidature_id)), new Set([CAP.appRefused, CAP.appTracked]));
    assert.ok(alias?.candidatures.every((c) => c.raison === "alias du Réseau"));
    assert.ok(!JSON.stringify(out).includes(CAP_SENTINELS.interviewNotes));
  });

  it("filtre par entreprise ; sans candidature, les entreprises suivies sont rendues (noms exacts)", async () => {
    const w = db();
    const only = await list(w, { entreprise: "Millennium Management" });
    assert.deepEqual(only.entretiens.map((e) => e.id).sort(), [IV.past, IV.upcoming, CAP.interviewMillennium].sort());
    w.db.application = w.db.application.filter((a) => a.id !== MLP.app);
    const none = await list(w, { entreprise: "Millennium Management" });
    assert.ok(none.entretiens.every((e) => e.candidatures.length === 0));
    assert.ok(none.entreprises_suivies.includes("Nova Trading"));
    assert.match(aRattacher.render(none), /aucune candidature suivie/);
  });

  it("base sans la page Entretiens (142) : le dit, et les écritures aussi", async () => {
    const bare = testCtx({ db: bareClient(), clock: fixedClock(TODAY) });
    const out = await aRattacher.run(bare, {});
    assert.equal(out.disponible, false);
    assert.match(aRattacher.render(out), /pas encore/);
    await assert.rejects(
      rattacher.run(bare, { entretien_id: IV.past, candidature_id: MLP.app }),
      (e) => e instanceof KairoError && e.code === "indisponible",
    );
  });
});
