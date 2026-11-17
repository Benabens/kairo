/**
 * Entraînement (Entretiens v2, 221) : `prochaine_question` sert dans l'ordre du moteur (à revoir,
 * puis les questions de la personne, puis celles vues en vrai, firmes visées d'abord),
 * `noter_reponse` écrit seul (marqueur `solo`) un passage daté et annulable, `ou_j_en_suis`
 * rend le même état que la page. Le code et les coordonnées des notes ne sortent jamais.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { KairoError } from "../../core/errors.js";
import { leakedCap } from "../../testing/capacites-db.js";
import { CAP, PROJECT_LINE, TODAY, TR, trainingCtx, trainingDb } from "../../testing/training-db.js";
import { YES } from "../../testing/write-db.js";
import annuler from "./annuler.js";
import noter from "./noter-reponse.js";
import ouJenSuis from "./ou-j-en-suis.js";
import prochaine from "./prochaine-question.js";

type W = ReturnType<typeof trainingDb>;
const next = (w: W, args: Parameters<typeof prochaine.run>[1] = {}, day = TODAY) => prochaine.run(trainingCtx(w, {}, day), args);
const grade = (w: W, args: Parameters<typeof noter.run>[1], day = TODAY) => noter.run(trainingCtx(w, {}, day), args);
const MINE = [TR.fit, TR.technique, CAP.exerciseA, CAP.exerciseB];

describe("outil prochaine_question", () => {
  it("d'abord tes questions jamais travaillées (la plus récente), avec tes projets pour juger", async () => {
    const w = trainingDb();
    const out = await next(w);
    assert.equal(out.statut, "question");
    assert.equal(out.question?.cle, TR.fit);
    assert.equal(out.question?.origine, "mes entretiens");
    assert.equal(out.question?.espace, "fit");
    assert.equal(out.question?.question_orale, "Présente-toi en deux minutes.");
    assert.match(out.question?.entretien ?? "", /^Acme Corp — technique du /);
    assert.deepEqual(out.contexte.projets, [PROJECT_LINE], "projets et expériences vivants seulement");
    assert.equal(out.pourquoi, "une de tes questions, jamais travaillée");
    assert.equal(out.reste.a_revoir, 0);
    assert.ok(out.reste.nouvelles > 50, "les vues en vrai comptent dans ce qui reste");
    assert.match(out.consigne, /noter_reponse/);
    assert.equal(out.jour, TODAY);
  });

  it("puis les questions vues en vrai : celles des firmes visées d'abord (Optiver, entretien à venir), sourcées", async () => {
    const w = trainingDb();
    const out = await next(w, { deja_servies: MINE });
    const q = out.question;
    assert.equal(q?.origine, "vue en vrai");
    assert.equal(q?.vue_chez[0]?.entreprise, "Optiver");
    assert.match(out.pourquoi, /Optiver, une firme que tu vises/);
    for (const v of q?.vue_chez ?? []) {
      assert.match(v.source.url, /^https:\/\//);
      assert.ok(v.source.citation.length > 0 && /^\d{4}-\d{2}-\d{2}$/.test(v.source.lu_le));
    }
    assert.equal(out.contexte.preparation?.entreprise, "Optiver", "la préparation de la firme vient avec");
    assert.ok((out.contexte.preparation?.tours.length ?? 0) > 0);
  });

  it("filtre par espace et par entreprise ; mode code : le lien de la plateforme", async () => {
    const w = trainingDb();
    const code = await next(w, { espace: "code" });
    assert.equal(code.question?.espace, "code");
    assert.ok(([CAP.exerciseA, CAP.exerciseB] as string[]).includes(code.question?.cle ?? ""));
    const js = await next(w, { espace: "code", entreprise: "Jane Street" });
    assert.equal(js.question?.cle, "shuffle-an-array");
    assert.match(js.question?.plateforme?.url ?? "", /^https:\/\/leetcode\.com\//);
    const none = await next(w, { espace: "fit", entreprise: "Nova Trading" });
    assert.equal(none.statut, "rien");
    assert.equal(none.question, null);
  });

  it("aucune note brute, aucun code, aucune coordonnée ne sort", async () => {
    const w = trainingDb();
    for (const cle of [CAP.exerciseA, CAP.exerciseB]) {
      const out = await next(w, { espace: "code", deja_servies: [CAP.exerciseA, CAP.exerciseB].filter((k) => k !== cle) });
      assert.equal(out.question?.cle, cle);
      assert.deepEqual(leakedCap(out), []);
      assert.deepEqual(leakedCap(prochaine.render(out)), []);
    }
  });

  it("base sans la 221 : indisponible, dit clairement", async () => {
    const w = trainingDb({ withoutTables: ["training_review"] });
    await assert.rejects(next(w), (e) => e instanceof KairoError && e.code === "indisponible");
  });
});

describe("outil noter_reponse (solo)", () => {
  it("écrit sans demander, rend le jour de retour ; la question ne revient pas avant", async () => {
    const w = trainingDb();
    const out = await grade(w, { cle: TR.fit, note: 2, retour: "Trop long, finis par pourquoi Acme." });
    assert.equal(out.statut, "notee");
    assert.ok(out.annulation, "annulable");
    const [row] = w.db.training_review;
    assert.equal(row?.exercise_id, TR.fit);
    assert.equal(row?.real_key, undefined);
    assert.equal(row?.grade, 2);
    assert.equal(row?.reviewed_on, TODAY);
    assert.equal(row?.origin, "mcp");
    assert.equal(row?.feedback, "Trop long, finis par pourquoi Acme.");
    assert.equal(out.revient_le, row?.due_on);
    assert.equal(out.passages, 1);
    assert.ok(out.dans_jours >= 1);
    // Plus servie aujourd'hui (pas à revoir) : la suivante est une autre de tes questions.
    const after = await next(w);
    assert.notEqual(after.question?.cle, TR.fit);
    assert.equal(after.question?.origine, "mes entretiens");
    // Le jour du retour, elle passe en tête, « à revoir ».
    const back = await next(w, {}, String(row?.due_on));
    assert.equal(back.question?.cle, TR.fit);
    assert.equal(back.pourquoi, "à revoir aujourd'hui");
    assert.equal(back.question?.derniere_note?.libelle, "Difficile");
  });

  it("la même note rejouée le même jour : rien en double", async () => {
    const w = trainingDb();
    const args = { cle: "shuffle-an-array", note: 3, retour: "Fisher-Yates juste, preuve d'uniformité à dire." } as const;
    assert.equal((await grade(w, args)).statut, "notee");
    assert.equal((await grade(w, args)).statut, "deja_notee");
    assert.equal(w.db.training_review.length, 1);
    assert.equal(w.db.training_review[0]?.real_key, "shuffle-an-array");
    assert.equal(w.db.training_review[0]?.exercise_id, undefined);
  });

  it("annuler retire le passage ; clé inconnue : introuvable ; sans abonnement : refusé", async () => {
    const w = trainingDb();
    const out = await grade(w, { cle: TR.technique, note: 4, retour: "Clair et complet." });
    assert.ok(out.annulation);
    const undone = await annuler.run(trainingCtx(w, { confirmer: YES }), { jeton: out.annulation.jeton });
    assert.equal(undone.statut, "annulee");
    assert.equal(w.db.training_review.length, 0);
    await assert.rejects(
      grade(w, { cle: "pas-une-question", note: 3, retour: "x" }),
      (e) => e instanceof KairoError && e.code === "introuvable",
    );
    const p = trainingDb({ access: false });
    await assert.rejects(
      grade(p, { cle: TR.fit, note: 3, retour: "Bien." }),
      (e) => e instanceof KairoError && e.code === "abonnement_requis",
    );
    assert.equal(p.db.training_review.length, 0);
  });
});

describe("outil ou_j_en_suis", () => {
  it("par espace et par compétence, faibles, historique, lien de la page", async () => {
    const w = trainingDb();
    await grade(w, { cle: TR.fit, note: 1, retour: "Pas préparé." });
    await grade(w, { cle: TR.technique, note: 4, retour: "Parfait." });
    const out = await ouJenSuis.run(trainingCtx(w), {});
    assert.equal(out.jour, TODAY);
    assert.equal(out.par_espace.map((e) => e.espace).join(","), "technique,fit,code");
    assert.equal(out.total.a_revoir, 0, "aucune revient le jour même");
    assert.equal(out.total.faibles, 1);
    assert.deepEqual(
      out.faibles.map((f) => f.cle),
      [TR.fit],
    );
    assert.equal(out.historique.length, 2);
    assert.equal(out.page, "https://app.kairocareer.app/entrainement");
    const fit = await ouJenSuis.run(trainingCtx(w), { espace: "fit" });
    assert.equal(fit.par_espace.length, 1);
    assert.match(ouJenSuis.render(out), /app\.kairocareer\.app\/entrainement/);
    assert.deepEqual(leakedCap(out), []);
  });
});
