import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { KairoError } from "../../core/errors.js";
import { InputRequiredSignal } from "../../core/interaction.js";
import { testCtx } from "../../testing/context.js";
import { APP_IDS } from "../../testing/fixtures.js";
import { NO, type WriteDbOptions, writeDb, YES } from "../../testing/write-db.js";
import tool from "./preparer-candidature.js";

const TODAY = "2026-01-10";
const setup = (opts: WriteDbOptions = {}) => writeDb(TODAY, opts);
const call = (w: ReturnType<typeof writeDb>, answers: Record<string, unknown> = {}, id = APP_IDS.interview) =>
  tool.run(testCtx({ db: w.client, answers }), { candidature_id: id });
const app = (w: ReturnType<typeof writeDb>) => w.db.application.find((a) => a.id === APP_IDS.interview) as Record<string, unknown>;

describe("outil preparer_candidature (exécution synchrone, client sans l'extension Tasks)", () => {
  it("la question dit qu'un brouillon est préparé et que rien n'est envoyé ; rien n'est lancé avant le oui", async () => {
    const w = setup();
    await assert.rejects(
      call(w),
      (e) =>
        e instanceof InputRequiredSignal && /rien n'est envoyé/.test(e.request.params.message) && /quota/.test(e.request.params.message),
    );
    assert.equal(w.db.apply_job.length, 0);
    assert.equal(app(w).apply_status, null);
  });

  it("compte public : `apply_status = queued` puis un travail `plan` du cloud (jamais `send`)", async () => {
    const w = setup();
    const out = await call(w, { confirmer: YES });
    assert.equal(out.statut, "en_file");
    assert.equal(app(w).apply_status, "queued");
    assert.deepEqual(
      w.db.apply_job.map((j) => [j.application_id, j.kind, j.status]),
      [[APP_IDS.interview, "plan", "queued"]],
    );
    assert.equal(w.db.llm_job.length, 0);
  });

  it("propriétaire : job `apply_plan` pour son Mac, aucun travail du cloud", async () => {
    const w = setup({ owner: true });
    const out = await call(w, { confirmer: YES });
    assert.equal(out.statut, "en_file");
    assert.match(out.message, /Mac/);
    assert.equal(w.db.apply_job.length, 0);
    assert.deepEqual(
      w.db.llm_job.map((j) => [j.kind, (j.payload as { opportunity: string }).opportunity]),
      [["apply_plan", app(w).opportunity_id]],
    );
  });

  it("déjà un travail ouvert (rejeu, double demande) : on rend celui-là, jamais un second", async () => {
    const w = setup();
    await call(w, { confirmer: YES });
    const again = await call(w, { confirmer: YES });
    assert.equal(again.statut, "en_file");
    assert.equal(w.db.apply_job.length, 1);
  });

  it("refus : rien n'est lancé", async () => {
    const w = setup();
    const out = await call(w, { confirmer: NO });
    assert.equal(out.statut, "refusee");
    assert.equal(w.db.apply_job.length, 0);
    assert.equal(app(w).apply_status, null);
  });

  it("candidature déjà envoyée, offre retirée, paywall : refusés avant la question", async () => {
    const sent = setup();
    app(sent).apply_status = "submitted";
    await assert.rejects(call(sent), (e) => e instanceof KairoError && e.code === "entree_invalide");
    const p = setup({ access: false });
    await assert.rejects(call(p), (e) => e instanceof KairoError && e.code === "acces_inactif");
    assert.equal(p.db.apply_job.length, 0);
    const gone = setup();
    gone.db.my_opportunity.find((o) => o.id === app(gone).opportunity_id)!.expired_at = "2026-01-01T00:00:00Z";
    await assert.rejects(call(gone), (e) => e instanceof KairoError && e.code === "entree_invalide");
  });

  it("re-préparation : la question dit que l'ancien dossier est gardé et les réponses saisies conservées", async () => {
    const w = setup();
    app(w).apply_status = "drafted";
    await assert.rejects(call(w), (e) => e instanceof InputRequiredSignal && /gardé en copie/.test(e.request.params.message));
  });

  it("déclare le support optionnel des tâches et des annotations honnêtes", () => {
    assert.equal(tool.taskSupport, "optional");
    // Le brouillon en place est remplacé ; l'exécuteur lit ensuite le formulaire en ligne de l'employeur.
    assert.deepEqual(tool.annotations, { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true });
  });
});
