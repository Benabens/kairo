/**
 * Règle « test passé » de l'app (`app/src/lib/interviews/outcome.ts`) dans les outils d'écriture des
 * Entretiens : un test en ligne rattaché, derrière la personne, clôt « Test en ligne à passer » (étape
 * « Test en ligne passé », carte recalculée) et marque faite l'échéance de CE test — jamais une autre
 * échéance, jamais une autre candidature, jamais supprimée ; rien avant la confirmation.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { InputRequiredSignal } from "../../core/interaction.js";
import { CAP_SENTINELS } from "../../testing/capacites-db.js";
import { IV, MLP, MLP2, saisieCtx, saisieDb } from "../../testing/saisie-db.js";
import { NO, YES } from "../../testing/write-db.js";
import ajouterEntretien from "./ajouter-entretien.js";
import majEntretien from "./mettre-a-jour-entretien.js";
import rattacher from "./rattacher-entretien.js";

// TODAY = 2026-01-10, horloge à midi UTC.
type W = ReturnType<typeof saisieDb>;
const appRow = (w: W, id = MLP.app) => w.db.application.find((a) => a.id === id) as Record<string, unknown>;
const eventsOf = (w: W, id = MLP.app) => w.db.application_event.filter((e) => e.application_id === id);
const ech = (w: W, id: string) => w.db.echeance.find((e) => e.id === id) as Record<string, unknown>;

/** L'invitation lue dans un e-mail le 05/01 : test à rendre avant le 12/01 (+ son échéance), un entretien fixé le 20/01. */
function invited(w: W): void {
  w.db.application_event.push({
    id: "ev-oa-mail",
    application_id: MLP.app,
    step: "oa",
    occurred_at: "2026-01-05T08:00:00Z",
    due_at: "2026-01-12T00:00:00Z",
    note: "Test en ligne reçu par e-mail",
    link: null,
    source: "email",
    created_at: "2026-01-05T08:00:00Z",
  });
  Object.assign(appRow(w), { status: "interview", current_step: "oa", next_action: null, next_action_date: "2026-01-12" });
  const row = (id: string, application_id: string, kind: string, due_day: string) => ({
    id,
    application_id,
    kind,
    title: kind === "test" ? "Test en ligne" : "Entretien",
    company: "Millennium Management",
    timing: kind === "test" ? "before" : "at",
    precision: "day",
    due_day,
    done_at: null,
    source: "email",
    source_key: `email:${id}`,
    created_at: "2026-01-05T08:00:00Z",
  });
  w.db.echeance.push(
    row("ech-test", MLP.app, "test", "2026-01-12"),
    row("ech-entretien", MLP.app, "interview", "2026-01-20"),
    row("ech-autre-candidature", MLP2.app, "test", "2026-01-12"),
  );
}

const codesignal = {
  entreprise: "Millennium Management",
  type: "online_test" as const,
  date: "2026-01-08",
  intitule: "CodeSignal General Coding Assessment",
  plateforme: "CodeSignal",
};

describe("règle « test passé » dans les outils d'écriture", () => {
  it("ajouter_entretien d'un test passé : rattaché, « à passer » clos, échéance du test faite — rien d'autre", async () => {
    const w = saisieDb({ secondMillennium: true });
    invited(w);
    const before = JSON.stringify(w.db.echeance);
    // La question d'abord, qui dit ce qui sera clos ; rien n'est écrit avant.
    await assert.rejects(
      ajouterEntretien.run(saisieCtx(w), { ...codesignal, candidature_id: MLP.app }),
      (e) =>
        e instanceof InputRequiredSignal && /Test en ligne passé/.test(JSON.stringify(e)) && /sera marquée faite/.test(JSON.stringify(e)),
    );
    assert.equal(JSON.stringify(w.db.echeance), before);
    const out = await ajouterEntretien.run(saisieCtx(w, { confirmer: YES }), { ...codesignal, candidature_id: MLP.app });
    assert.equal(out.statut, "ajoute");
    assert.deepEqual(out.test_clos, {
      etape: "Test en ligne passé du 2026-01-08",
      prochaine_action: "Attendre la suite, relancer le 18 janv.",
      echeances_closes: 1,
      echeances_a_cocher: 0,
    });
    const steps = eventsOf(w).map((e) => `${e.step} ${e.occurred_at}`);
    assert.ok(steps.includes("oa 2026-01-08T12:00:00.000Z"), steps.join(", "));
    assert.ok(steps.includes("oa_done 2026-01-08T12:00:01.000Z"), steps.join(", "));
    const note = String(eventsOf(w).find((e) => e.step === "oa_done")?.note);
    assert.equal(note, "CodeSignal General Coding Assessment. Échéance du test du 12 janv. marquée faite.");
    assert.equal(appRow(w).current_step, "oa_done");
    assert.equal(appRow(w).next_action, "Attendre la suite, relancer le 18 janv.");
    assert.equal(appRow(w).notes, CAP_SENTINELS.interviewNotes, "les notes de la carte ne sont pas réécrites");
    assert.ok(ech(w, "ech-test").done_at, "l'échéance du test est faite");
    assert.equal(w.db.echeance.length, 3, "aucune échéance supprimée");
    assert.equal(ech(w, "ech-entretien").done_at, null, "un autre type n'est pas touché");
    assert.equal(ech(w, "ech-autre-candidature").done_at, null, "une autre candidature n'est pas touchée");
    assert.match(out.message, /Test en ligne passé : la candidature attend la suite, l'échéance du test est marquée faite/);
  });

  it("le cas réel : test déjà noté ET rattaché (étape « Test en ligne » posée), encore « à passer » → rattacher_entretien le clôt, une fois", async () => {
    const w = saisieDb();
    invited(w);
    const iv = w.db.interview.find((r) => r.id === IV.past) as Record<string, unknown>;
    Object.assign(iv, { kind: "online_test", application_id: MLP.app, title: "CodeSignal GCA", platform: "CodeSignal" });
    w.db.application_event.push({
      id: "ev-oa-link",
      application_id: MLP.app,
      step: "oa",
      occurred_at: "2026-01-08T12:00:00Z",
      due_at: null,
      note: "CodeSignal GCA",
      link: null,
      source: "manual",
      created_at: "2026-01-09T09:00:00Z",
    });
    Object.assign(appRow(w), { next_action: "Test en ligne à passer", next_action_date: null });
    const refused = await rattacher.run(saisieCtx(w, { confirmer: NO }), { entretien_id: IV.past, candidature_id: MLP.app });
    assert.equal(refused.statut, "refusee");
    assert.equal(ech(w, "ech-test").done_at, null);
    assert.equal(eventsOf(w).length, 3);
    const out = await rattacher.run(saisieCtx(w, { confirmer: YES }), { entretien_id: IV.past, candidature_id: MLP.app });
    assert.equal(out.statut, "rattache");
    assert.equal(out.etape_ajoutee, null, "l'étape du test était déjà là");
    assert.equal(out.test_clos?.echeances_closes, 1);
    assert.equal(out.prochaine_action, "Attendre la suite, relancer le 18 janv.");
    assert.equal(appRow(w).next_action, "Attendre la suite, relancer le 18 janv.");
    assert.equal(eventsOf(w).filter((e) => e.step === "oa_done").length, 1);
    // Rejouer : rien de plus (l'étape notée ce jour-là n'est jamais refaite).
    const again = await rattacher.run(saisieCtx(w, { confirmer: YES }), { entretien_id: IV.past, candidature_id: MLP.app });
    assert.equal(again.statut, "deja_rattache");
    assert.equal(eventsOf(w).filter((e) => e.step === "oa_done").length, 1);
  });

  it("une échéance rouverte à la main ne se referme pas au rejeu", async () => {
    const w = saisieDb();
    invited(w);
    const added = await ajouterEntretien.run(saisieCtx(w, { confirmer: YES }), { ...codesignal, candidature_id: MLP.app });
    assert.ok(ech(w, "ech-test").done_at);
    ech(w, "ech-test").done_at = null;
    const out = await rattacher.run(saisieCtx(w, { confirmer: YES }), {
      entretien_id: String(added.entretien?.id),
      candidature_id: MLP.app,
    });
    assert.equal(out.statut, "deja_rattache");
    assert.equal(ech(w, "ech-test").done_at, null);
  });

  it("mettre_a_jour_entretien : le résultat d'un test rattaché à venir clôt « à passer » ; annulé ne clôt rien", async () => {
    const w = saisieDb();
    invited(w);
    const iv = w.db.interview.find((r) => r.id === IV.upcoming) as Record<string, unknown>;
    // Test daté du 11/01 (demain), rattaché, son étape notée.
    Object.assign(iv, { kind: "online_test", held_on: "2026-01-11", application_id: MLP.app, title: null, platform: "HackerRank" });
    const cancelled = await majEntretien.run(saisieCtx(w, { confirmer: YES }), { entretien_id: IV.upcoming, resultat: "cancelled" });
    assert.equal(cancelled.test_clos, null);
    assert.equal(ech(w, "ech-test").done_at, null);
    assert.equal(eventsOf(w).filter((e) => e.step === "oa_done").length, 0);
    const out = await majEntretien.run(saisieCtx(w, { confirmer: YES }), { entretien_id: IV.upcoming, resultat: "passed" });
    assert.equal(out.statut, "mis_a_jour");
    assert.equal(out.test_clos?.echeances_closes, 1);
    assert.equal(
      String(eventsOf(w).find((e) => e.step === "oa_done")?.note),
      "HackerRank · Réussi. Échéance du test du 12 janv. marquée faite.",
    );
    assert.deepEqual(
      out.suite_candidature?.echeances_a_venir,
      [{ titre: "Entretien", le: "2026-01-20" }],
      "l'entretien reste, à cocher par la personne",
    );
    assert.doesNotMatch(out.message, /affiche encore la prochaine action/);
  });

  it("deux échéances de test à des dates différentes : aucune n'est close, la question et l'étape le disent", async () => {
    const w = saisieDb();
    invited(w);
    w.db.echeance.push({ ...ech(w, "ech-test"), id: "ech-test-2", due_day: "2026-01-15", source_key: "email:2" });
    const out = await ajouterEntretien.run(saisieCtx(w, { confirmer: YES }), { ...codesignal, candidature_id: MLP.app });
    assert.equal(out.test_clos?.echeances_closes, 0);
    assert.equal(out.test_clos?.echeances_a_cocher, 2);
    assert.equal(ech(w, "ech-test").done_at, null);
    assert.equal(ech(w, "ech-test-2").done_at, null);
    assert.match(String(eventsOf(w).find((e) => e.step === "oa_done")?.note), /coche toi-même celle de ce test/);
  });

  it("un entretien (pas un test) ou un test en attente le jour même : rien n'est clos", async () => {
    const w = saisieDb();
    invited(w);
    const tech = await ajouterEntretien.run(saisieCtx(w, { confirmer: YES }), {
      ...codesignal,
      type: "technical",
      intitule: "Tour 1",
      candidature_id: MLP.app,
    });
    assert.equal(tech.test_clos, null);
    const today = await ajouterEntretien.run(saisieCtx(w, { confirmer: YES }), {
      ...codesignal,
      date: "2026-01-10",
      intitule: "Second test",
      candidature_id: MLP.app,
    });
    assert.equal(today.test_clos, null);
    assert.equal(ech(w, "ech-test").done_at, null);
  });
});
