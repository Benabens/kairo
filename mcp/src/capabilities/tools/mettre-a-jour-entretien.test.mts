import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { KairoError } from "../../core/errors.js";
import { InputRequiredSignal } from "../../core/interaction.js";
import { CAP, CAP_SENTINELS } from "../../testing/capacites-db.js";
import { IV, MLP, saisieCtx, saisieDb } from "../../testing/saisie-db.js";
import { NO, YES } from "../../testing/write-db.js";
import majEntretien from "./mettre-a-jour-entretien.js";

type Args = Parameters<typeof majEntretien.run>[1];
const run = (w: ReturnType<typeof saisieDb>, args: Args, answers: Record<string, unknown> = {}) =>
  majEntretien.run(saisieCtx(w, answers), args);
const iv = (w: ReturnType<typeof saisieDb>, id: string) => w.db.interview.find((r) => r.id === id) as Record<string, unknown>;

describe("outil mettre_a_jour_entretien", () => {
  it("résultat avec confirmation (avant → après) ; notes AJOUTÉES à la suite, jamais remplacées ni renvoyées", async () => {
    const w = saisieDb();
    await assert.rejects(run(w, { entretien_id: CAP.interviewAcme, resultat: "passed" }), (e) => e instanceof InputRequiredSignal);
    assert.equal(iv(w, CAP.interviewAcme).outcome, "pending");
    const out = await run(
      w,
      {
        entretien_id: CAP.interviewAcme,
        resultat: "passed",
        ajouter_aux_notes: "Questions sur les index.",
        ajouter_a_retenu: "Revoir les B-trees.",
      },
      { confirmer: YES },
    );
    assert.equal(out.statut, "mis_a_jour");
    const row = iv(w, CAP.interviewAcme);
    assert.equal(row.outcome, "passed");
    assert.equal(row.notes, `${CAP_SENTINELS.interviewNotes}\n\nQuestions sur les index.`);
    assert.equal(row.takeaways, "Revoir les B-trees.");
    assert.ok(out.changements.includes("Résultat : en attente → réussi"));
    assert.ok(!JSON.stringify(out).includes(CAP_SENTINELS.interviewNotes), "les notes existantes ne sortent jamais");
  });

  it("résultat sur un entretien rattaché : dit ce que la candidature affiche encore, sans y écrire", async () => {
    const w = saisieDb();
    const app = w.db.application.find((a) => a.id === MLP.app) as Record<string, unknown>;
    iv(w, IV.upcoming).application_id = MLP.app;
    w.db.echeance.push({
      id: "ech-1",
      application_id: MLP.app,
      kind: "interview",
      title: "Dernier tour",
      due_day: "2026-01-14",
      done_at: null,
    });
    const before = JSON.stringify(app);
    const out = await run(w, { entretien_id: IV.upcoming, resultat: "rejected" }, { confirmer: YES });
    assert.equal(out.suite_candidature?.candidature.id, MLP.app);
    assert.deepEqual(out.suite_candidature?.echeances_a_venir, [{ titre: "Dernier tour", le: "2026-01-14" }]);
    assert.equal(out.suite_candidature?.prochaine_action, "Relancer le 30 déc.");
    assert.match(out.message, /coche-la « faite » dans Échéances/);
    assert.equal(JSON.stringify(app), before, "la candidature n'est pas touchée");
    assert.equal(w.db.echeance[0]?.done_at, null, "l'échéance n'est pas close à la main");
  });

  it("champs courts nettoyés par la règle de l'app ; rien de différent → aucune question", async () => {
    const w = saisieDb();
    await run(w, { entretien_id: IV.past, plateforme: " Code  Pair ", duree_minutes: 45 }, { confirmer: YES });
    assert.equal(iv(w, IV.past).platform, "Code Pair");
    assert.equal(iv(w, IV.past).duration_minutes, 45);
    const same = await run(w, { entretien_id: IV.past, plateforme: "Code Pair", resultat: "pending" });
    assert.equal(same.statut, "inchange");
  });

  it("refus : rien d'écrit ; modifié ailleurs entre la lecture et l'écriture : conflit ; trop long : refusé", async () => {
    const w = saisieDb();
    assert.equal((await run(w, { entretien_id: IV.past, resultat: "passed" }, { confirmer: NO })).statut, "refusee");
    assert.equal(iv(w, IV.past).outcome, "pending");
    let bump = true;
    const c = saisieDb({
      onAccessCheck: (d) => {
        const r = d.interview.find((x) => x.id === IV.past);
        if (r && bump) r.updated_at = "2099-01-01T00:00:00Z";
        bump = false;
      },
    });
    await assert.rejects(
      run(c, { entretien_id: IV.past, resultat: "passed" }, { confirmer: YES }),
      (e) => e instanceof KairoError && e.code === "conflit",
    );
    assert.equal(iv(c, IV.past).outcome, "pending");
    iv(w, IV.past).notes = "x".repeat(19990);
    await assert.rejects(
      run(w, { entretien_id: IV.past, ajouter_aux_notes: "un ajout trop long" }, { confirmer: YES }),
      (e) => e instanceof KairoError && e.code === "entree_invalide",
    );
  });

  it("paywall : refusé avant la question ; entretien inconnu : introuvable", async () => {
    const p = saisieDb({ access: false });
    await assert.rejects(
      run(p, { entretien_id: IV.past, resultat: "passed" }, { confirmer: YES }),
      (e) => e instanceof KairoError && e.code === "abonnement_requis",
    );
    assert.equal(iv(p, IV.past).outcome, "pending");
    await assert.rejects(
      run(p, { entretien_id: "00000000-0000-4000-8000-000000000000", resultat: "passed" }),
      (e) => e instanceof KairoError && e.code === "introuvable",
    );
  });
});
