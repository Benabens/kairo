import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { KairoError } from "../../core/errors.js";
import { InputRequiredSignal } from "../../core/interaction.js";
import { CAP, CAP_SENTINELS } from "../../testing/capacites-db.js";
import { SAISIE_SENTINEL, saisieCtx, saisieDb } from "../../testing/saisie-db.js";
import { NO, YES } from "../../testing/write-db.js";
import ajouter from "./ajouter-reponse.js";

type Args = Parameters<typeof ajouter.run>[1];
const run = (w: ReturnType<typeof saisieDb>, args: Args, answers: Record<string, unknown> = {}) => ajouter.run(saisieCtx(w, answers), args);
const CODE = `def solution(a):\n    return sorted(a)  # ${SAISIE_SENTINEL}\n`;
const answersOf = (w: ReturnType<typeof saisieDb>, ex: string) => w.db.interview_answer.filter((a) => a.exercise_id === ex);

describe("outil ajouter_reponse", () => {
  it("demande la confirmation, puis garde le code tel quel ; le code ne ressort jamais", async () => {
    const w = saisieDb();
    await assert.rejects(run(w, { exercice_id: CAP.exerciseB, code: CODE }), (e) => e instanceof InputRequiredSignal);
    assert.equal(answersOf(w, CAP.exerciseB).length, 0);
    const out = await run(
      w,
      { exercice_id: CAP.exerciseB, code: CODE, libelle: "Solution rendue", note: "12/15 tests" },
      { confirmer: YES },
    );
    assert.equal(out.statut, "ajoute");
    const [row] = answersOf(w, CAP.exerciseB);
    assert.equal(row?.code, CODE.replace(/\s+$/, ""), "règle de l'app : seules les lignes vides de la fin partent");
    assert.equal(row?.language, "python", "défaut de l'app");
    assert.equal(row?.label, "Solution rendue");
    assert.equal(row?.note, "12/15 tests");
    assert.equal(out.lignes, 2);
    assert.ok(!JSON.stringify(out).includes(SAISIE_SENTINEL) && !ajouter.render(out).includes(SAISIE_SENTINEL));
  });

  it("par l'entretien et le rang de l'exercice ; réponse orale en prose (« text »)", async () => {
    const w = saisieDb();
    // Fixture Nova : n° 1 = « Carnet d'ordres » (position 0).
    const out = await run(
      w,
      { entretien_id: CAP.interviewNova, numero: 1, code: "J'ai expliqué le tas.", langage: "Text" },
      { confirmer: YES },
    );
    assert.equal(out.exercice.id, CAP.exerciseA);
    assert.equal(answersOf(w, CAP.exerciseA).at(-1)?.language, "text");
    await assert.rejects(
      run(w, { entretien_id: CAP.interviewNova, numero: 9, code: "x" }),
      (e) => e instanceof KairoError && e.code === "introuvable" && /2 exercices/.test(e.message),
    );
    await assert.rejects(run(w, { code: "x" }), (e) => e instanceof KairoError && e.code === "entree_invalide");
  });

  it("le même code déjà gardé (de l'app ou d'un appel précédent) : rien en double, aucune question", async () => {
    const w = saisieDb();
    const n = answersOf(w, CAP.exerciseA).length;
    const out = await run(w, { exercice_id: CAP.exerciseA, code: `${CAP_SENTINELS.answerCode}\n\n` });
    assert.equal(out.statut, "deja_la");
    assert.equal(answersOf(w, CAP.exerciseA).length, n);
    assert.ok(!JSON.stringify(out).includes(CAP_SENTINELS.answerCode));
    await run(w, { exercice_id: CAP.exerciseB, code: CODE }, { confirmer: YES });
    assert.equal((await run(w, { exercice_id: CAP.exerciseB, code: CODE })).statut, "deja_la");
  });

  it("refus : rien d'écrit ; paywall : refusé ; exercice inconnu : introuvable", async () => {
    const w = saisieDb();
    assert.equal((await run(w, { exercice_id: CAP.exerciseB, code: CODE }, { confirmer: NO })).statut, "refusee");
    assert.equal(answersOf(w, CAP.exerciseB).length, 0);
    const p = saisieDb({ access: false });
    await assert.rejects(
      run(p, { exercice_id: CAP.exerciseB, code: CODE }, { confirmer: YES }),
      (e) => e instanceof KairoError && e.code === "abonnement_requis",
    );
    await assert.rejects(
      run(w, { exercice_id: "00000000-0000-4000-8000-000000000000", code: CODE }),
      (e) => e instanceof KairoError && e.code === "introuvable",
    );
  });
});
