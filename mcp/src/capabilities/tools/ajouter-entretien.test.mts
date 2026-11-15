import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fixedClock } from "../../core/clock.js";
import { KairoError } from "../../core/errors.js";
import { InputRequiredSignal } from "../../core/interaction.js";
import { stableUuid } from "../../kairo/ecritures.js";
import { bareClient, TODAY } from "../../testing/capacites-db.js";
import { envelope, modernMeta, TEST_USER, testAuth, testCtx, testEngine } from "../../testing/context.js";
import { MLP, MLP2, pick, SAISIE_SENTINEL, saisieCtx, saisieDb } from "../../testing/saisie-db.js";
import { NO, YES } from "../../testing/write-db.js";
import ajouter from "./ajouter-entretien.js";

type Args = Parameters<typeof ajouter.run>[1];
const SIG = {
  entreprise: "Susquehanna",
  type: "online_test",
  date: "2026-01-09",
  intitule: "CodeSignal General Coding Assessment",
  plateforme: "CodeSignal",
} as const satisfies Args;
const MLP_LABEL = "Millennium Management — Quant Developer Intern (Candidaté)";
const MLP2_LABEL = "Millennium Management — Software Engineer Intern (Repéré)";

const run = (w: ReturnType<typeof saisieDb>, args: Args, answers: Record<string, unknown> = {}) => ajouter.run(saisieCtx(w, answers), args);
const asked = (key: string) => (e: unknown) => e instanceof InputRequiredSignal && JSON.stringify(e).includes(key);
const added = (w: ReturnType<typeof saisieDb>, n0: number) => w.db.interview.slice(n0);

describe("outil ajouter_entretien", () => {
  it("sans candidature chez l'entreprise : demande la confirmation, puis écrit la ligne de l'app — rien d'inventé", async () => {
    const w = saisieDb();
    const n0 = w.db.interview.length;
    await assert.rejects(run(w, SIG), (e) => e instanceof InputRequiredSignal);
    assert.equal(w.db.interview.length, n0, "rien avant la confirmation");
    const out = await run(w, { ...SIG, notes: SAISIE_SENTINEL }, { confirmer: YES });
    assert.equal(out.statut, "ajoute");
    const [row] = added(w, n0);
    assert.ok(row);
    assert.equal(row.id, out.entretien?.id);
    assert.equal(row.company, "Susquehanna");
    assert.equal(row.kind, "online_test");
    assert.equal(row.held_on, "2026-01-09");
    assert.equal(row.title, "CodeSignal General Coding Assessment");
    assert.equal(row.platform, "CodeSignal");
    assert.equal(row.outcome, "pending", "défaut de l'app");
    for (const k of ["role", "language", "duration_minutes", "application_id"]) assert.equal(row[k], null, `${k} absent → null`);
    assert.match(String(row.import_key), /^mcp:[0-9a-f]{40}$/);
    assert.equal(row.notes, SAISIE_SENTINEL);
    assert.equal(out.candidature, null);
    assert.match(out.message, /Sans rattachement/);
    assert.ok(!JSON.stringify(out).includes(SAISIE_SENTINEL), "les notes ne ressortent jamais");
    assert.ok(!ajouter.render(out).includes(SAISIE_SENTINEL));
  });

  it("les règles de saisie de l'app : espaces resserrés, entreprise vide refusée", async () => {
    const w = saisieDb();
    const n0 = w.db.interview.length;
    await run(w, { ...SIG, entreprise: "  Susquehanna   International  ", plateforme: " Code  Signal " }, { confirmer: YES });
    const [row] = added(w, n0);
    assert.equal(row?.company, "Susquehanna International");
    assert.equal(row?.platform, "Code Signal");
    await assert.rejects(run(w, { ...SIG, entreprise: "   " }), (e) => e instanceof KairoError && e.code === "entree_invalide");
  });

  it("une seule candidature chez l'entreprise : Kairo la PROPOSE, la personne choisit ; puis la règle de rattachement de l'app", async () => {
    const w = saisieDb();
    const args: Args = { entreprise: "Millennium Management", type: "online_test", date: "2026-01-12", intitule: "HackerRank OA" };
    await assert.rejects(run(w, args), asked("candidature"));
    await assert.rejects(run(w, args, { candidature: pick(MLP_LABEL) }), asked("confirmer"));
    const out = await run(w, args, { candidature: pick(MLP_LABEL), confirmer: YES });
    assert.equal(out.statut, "ajoute");
    const id = out.entretien?.id as string;
    const row = w.db.interview.find((r) => r.id === id);
    assert.equal(row?.application_id, MLP.app);
    // Même étape (et même id) que `rattacher_entretien` écrirait : un appel suivant ne la double pas.
    const ev = w.db.application_event.find((e) => e.application_id === MLP.app && e.step === "oa");
    assert.equal(ev?.id, stableUuid(TEST_USER, "rattacher_entretien", id, MLP.app, "online_test", "2026-01-12"));
    assert.equal(ev?.note, "HackerRank OA");
    const app = w.db.application.find((a) => a.id === MLP.app);
    assert.equal(app?.status, "interview");
    assert.equal(app?.notes !== undefined, true);
    assert.equal(w.db.echeance.length, 0, "règle de l'app : un test n'a d'échéance qu'avec une date limite");
    assert.equal(out.colonne_avant, "Candidaté");
    assert.equal(out.candidature?.etape, "Entretien");
    assert.match(out.message, /Candidaté → Entretien/);
  });

  it("« Ne pas rattacher » : noté sans lien, la candidature ne bouge pas", async () => {
    const w = saisieDb();
    const out = await run(
      w,
      { entreprise: "Millennium Management", type: "technical", date: "2026-01-12" },
      { candidature: pick("Ne pas rattacher"), confirmer: YES },
    );
    assert.equal(out.statut, "ajoute");
    assert.equal(w.db.interview.find((r) => r.id === out.entretien?.id)?.application_id, null);
    assert.equal(w.db.application.find((a) => a.id === MLP.app)?.status, "applied");
    assert.equal(w.db.application_event.filter((e) => e.application_id === MLP.app).length, 1);
  });

  it("rattachement ambigu : jamais deviné — les deux candidatures sont proposées, celle choisie est rattachée", async () => {
    const w = saisieDb({ secondMillennium: true });
    const args: Args = { entreprise: "Millennium Management", type: "phone_screen", date: "2026-01-11" };
    const signal = await run(w, args).catch((e: unknown) => e);
    assert.ok(signal instanceof InputRequiredSignal);
    const text = JSON.stringify(signal);
    assert.ok(text.includes(MLP_LABEL) && text.includes(MLP2_LABEL) && text.includes("Ne pas rattacher"));
    const out = await run(w, args, { candidature: pick(MLP2_LABEL), confirmer: YES });
    assert.equal(w.db.interview.find((r) => r.id === out.entretien?.id)?.application_id, MLP2.app);
    assert.equal(w.db.application.find((a) => a.id === MLP.app)?.status, "applied", "l'autre ne bouge pas");
  });

  it("avec candidature_id : pas de choix demandé ; candidature mise de côté ou inconnue refusée", async () => {
    const w = saisieDb({ secondMillennium: true });
    const args: Args = { entreprise: "Millennium Management", type: "final_round", date: "2026-01-20", candidature_id: MLP.app };
    await assert.rejects(run(w, args), asked("confirmer"));
    const out = await run(w, args, { confirmer: YES });
    assert.equal(out.candidature?.id, MLP.app);
    assert.equal(out.echeance_ajoutee, true, "un dernier tour à venir écrit son échéance");
    assert.equal(w.db.echeance[0]?.due_day, "2026-01-20");
    const unknown = "00000000-0000-4000-8000-000000000000";
    await assert.rejects(
      run(w, { ...args, date: "2026-01-21", candidature_id: unknown }),
      (e) => e instanceof KairoError && e.code === "introuvable",
    );
    (w.db.application.find((a) => a.id === MLP2.app) as Record<string, unknown>).status = "ignored";
    await assert.rejects(
      run(w, { ...args, date: "2026-01-22", candidature_id: MLP2.app }),
      (e) => e instanceof KairoError && e.code === "entree_invalide",
    );
    await assert.rejects(
      run(w, { ...args, sans_candidature: true }),
      (e) => e instanceof KairoError && e.code === "entree_invalide" && /s'excluent/.test(e.message),
    );
  });

  it("doublon (même entreprise, même jour, même intitulé, casse et accents ignorés) : aucune question, rien d'écrit", async () => {
    const w = saisieDb();
    const n0 = w.db.interview.length;
    // Fixture : « Millennium Management — Entretien technique Python », 2026-01-08.
    const out = await run(w, {
      entreprise: "millennium management",
      type: "technical",
      date: "2026-01-08",
      intitule: "entretien  technique python",
    });
    assert.equal(out.statut, "deja_note");
    assert.equal(w.db.interview.length, n0);
    assert.match(out.message, /Rien n'a été ajouté en double/);
    assert.match(out.message, /ajouter_exercices/);
  });

  it("un côté sans intitulé et le même type : le même entretien (pas de second par un intitulé ajouté)", async () => {
    const w = saisieDb();
    const n0 = w.db.interview.length;
    // Fixture : « Millennium Management — Dernier tour », 2026-01-14, sans intitulé.
    const out = await run(w, { entreprise: "Millennium Management", type: "final_round", date: "2026-01-14", intitule: "Superday" });
    assert.equal(out.statut, "deja_note");
    assert.equal(w.db.interview.length, n0);
    const other = await run(
      w,
      { entreprise: "Millennium Management", type: "phone_screen", date: "2026-01-14", sans_candidature: true },
      { confirmer: YES },
    );
    assert.equal(other.statut, "ajoute", "un autre type ce jour-là est un autre entretien");
  });

  it("même jour, autre intitulé : ce n'est pas un doublon, la question le signale", async () => {
    const w = saisieDb();
    const args: Args = {
      entreprise: "Millennium Management",
      type: "technical",
      date: "2026-01-08",
      intitule: "Tour 2",
      sans_candidature: true,
    };
    const signal = await run(w, args).catch((e: unknown) => e);
    assert.match(JSON.stringify(signal), /Déjà noté ce jour-là/);
    const out = await run(w, args, { confirmer: YES });
    assert.equal(out.statut, "ajoute");
    assert.equal(out.meme_jour.length, 1);
  });

  it("rejouer après l'ajout : déjà noté, rien en double (id stable)", async () => {
    const w = saisieDb();
    await run(w, SIG, { confirmer: YES });
    const n = w.db.interview.length;
    const again = await run(w, SIG, { confirmer: YES });
    assert.equal(again.statut, "deja_note");
    assert.equal(w.db.interview.length, n);
  });

  it("refus de la confirmation ou du choix : rien n'est écrit", async () => {
    const w = saisieDb();
    const n0 = w.db.interview.length;
    assert.equal((await run(w, SIG, { confirmer: NO })).statut, "refusee");
    const args: Args = { entreprise: "Millennium Management", type: "technical", date: "2026-01-12" };
    assert.equal((await run(w, args, { candidature: NO })).statut, "refusee");
    assert.equal((await run(w, args, { candidature: pick(MLP_LABEL), confirmer: NO })).statut, "refusee");
    assert.equal(w.db.interview.length, n0);
    assert.equal(w.db.application.find((a) => a.id === MLP.app)?.status, "applied");
    assert.equal(w.db.echeance.length, 0);
  });

  it("paywall : refusé avant la question, rien d'écrit ; base sans la 142 : indisponible", async () => {
    const p = saisieDb({ access: false });
    const n0 = p.db.interview.length;
    await assert.rejects(run(p, SIG, { confirmer: YES }), (e) => e instanceof KairoError && e.code === "abonnement_requis");
    assert.equal(p.db.interview.length, n0);
    const bare = testCtx({ db: bareClient(), clock: fixedClock(TODAY) });
    await assert.rejects(ajouter.run(bare, SIG), (e) => e instanceof KairoError && e.code === "indisponible");
  });

  it("carte dépendante d'un dossier en préparation : noté SANS rattachement, dit dans la question", async () => {
    const w = saisieDb();
    Object.assign(w.db.application.find((a) => a.id === MLP.app) as Record<string, unknown>, {
      apply_status: "approved",
      status: "rejected",
      dossier: { fields: [SAISIE_SENTINEL] },
    });
    const args: Args = { entreprise: "Millennium Management", type: "technical", date: "2026-01-12", candidature_id: MLP.app };
    const signal = await run(w, args).catch((e: unknown) => e);
    assert.match(JSON.stringify(signal), /SANS rattachement/);
    const out = await run(w, args, { confirmer: YES });
    assert.equal(out.candidature, null);
    assert.equal(w.db.interview.find((r) => r.id === out.entretien?.id)?.application_id, null);
    assert.ok(!JSON.stringify(out).includes(SAISIE_SENTINEL));
  });

  it("par le moteur (MRTR 2026-07-28) : choix, puis confirmation, puis écriture ; requestState à usage unique", async () => {
    const engine = await testEngine({ clock: fixedClock(TODAY) });
    const w = saisieDb();
    const auth = testAuth(w.client);
    const params = {
      name: "ajouter_entretien",
      arguments: { entreprise: "Millennium Management", type: "online_test", date: "2026-01-12" },
      _meta: modernMeta({ elicitation: { form: {} } }),
    };
    const first = await engine.handle(envelope("tools/call", params, { auth }));
    assert.equal(first.resultType, "input_required");
    assert.ok(JSON.stringify(first.inputRequests).includes("candidature"));
    const second = await engine.handle(
      envelope("tools/call", { ...params, requestState: first.requestState, inputResponses: { candidature: pick(MLP_LABEL) } }, { auth }),
    );
    assert.equal(second.resultType, "input_required");
    assert.ok(JSON.stringify(second.inputRequests).includes("confirmer"));
    const n0 = w.db.interview.length;
    const retry = { ...params, requestState: second.requestState, inputResponses: { confirmer: YES } };
    const third = await engine.handle(envelope("tools/call", retry, { auth }));
    assert.equal(third.resultType, "complete");
    assert.equal((third.structuredContent as Record<string, unknown>).statut, "ajoute");
    assert.equal(w.db.interview.length, n0 + 1);
    await assert.rejects(engine.handle(envelope("tools/call", retry, { auth })), (e: { code: number }) => e.code === -32602);
  });

  it("annotations : déplace la carte une fois rattaché (destructif, comme rattacher_entretien), rejouable", () => {
    assert.deepEqual(ajouter.annotations, { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false });
  });
});
