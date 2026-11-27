/**
 * Mes compétences (227), les écritures : `ajouter_au_cours` (solo, un ajout daté, jamais fondu dans
 * le cours), `creer_sujet` (une compétence ou un projet), `relier_sujet` (poser ou retirer un sujet
 * sur des questions), `ajouter_exercices` avec leurs compétences. Tout s'annule 7 jours.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { KairoError } from "../../core/errors.js";
import { TEST_USER } from "../../testing/context.js";
import { CAP, TR, trainingCtx, trainingDb } from "../../testing/training-db.js";
import { NO, YES } from "../../testing/write-db.js";
import ajouterAuCours from "./ajouter-au-cours.js";
import ajouterExercices from "./ajouter-exercices.js";
import annuler from "./annuler.js";
import creerSujet from "./creer-sujet.js";
import prochaine from "./prochaine-question.js";
import relierSujet from "./relier-sujet.js";

const course = (subject: string, label: string, body = "", kind = "skill") => ({
  id: globalThis.crypto.randomUUID(),
  user_id: TEST_USER,
  subject,
  label,
  body,
  kind,
  origin: "vault",
  source_url: null,
  synced_hash: null,
  created_at: "2026-11-20T10:00:00Z",
  updated_at: "2026-11-20T10:00:00Z",
});

function world() {
  const w = trainingDb();
  w.db.subject_course = [];
  w.db.subject_course_entry = [];
  return w;
}
const undo = async (w: ReturnType<typeof world>, jeton: string) => annuler.run(trainingCtx(w, { confirmer: YES }), { jeton });

describe("outil ajouter_au_cours (solo)", () => {
  it("ajoute un morceau daté sous le cours, sans toucher au cours, sans demander ; annulable", async () => {
    const w = world();
    w.db.subject_course.push(course("rag", "RAG (retrieval-augmented generation)", "Le retrieval d'abord."));
    const out = await ajouterAuCours.run(trainingCtx(w), { sujet: "RAG", texte: "Delta query + **deltaLink**." });
    assert.equal(out.statut, "ajoute");
    assert.deepEqual(out.sujet, { cle: "rag", titre: "RAG (retrieval-augmented generation)" });
    assert.equal(w.db.subject_course[0]?.body, "Le retrieval d'abord.");
    assert.equal(w.db.subject_course_entry.length, 1);
    assert.equal(w.db.subject_course_entry[0]?.origin, "mcp");
    assert.ok(out.annulation);
    const undone = await undo(w, out.annulation.jeton);
    assert.equal(undone.statut, "annulee");
    assert.equal(w.db.subject_course_entry.length, 0);
    assert.equal(w.db.subject_course.length, 1, "le cours reste");
  });

  it("sujet sans cours : le crée vide (sous le titre du vocabulaire), puis l'ajout ; le même texte deux fois n'écrit rien", async () => {
    const w = world();
    const out = await ajouterAuCours.run(trainingCtx(w), { sujet: "Fit & motivation", texte: "Deux questions prêtes." });
    assert.deepEqual(out.sujet, { cle: "behavioral", titre: "Fit / comportemental" });
    assert.equal(w.db.subject_course.length, 1);
    assert.equal(w.db.subject_course[0]?.body, "");
    const again = await ajouterAuCours.run(trainingCtx(w), { sujet: "fit", texte: "Deux questions prêtes." });
    assert.equal(again.statut, "deja_la");
    assert.equal(w.db.subject_course_entry.length, 1);
  });

  it("prochaine_question le relit dans `contexte.cours.ajouts`", async () => {
    const w = world();
    w.db.interview_tag.push({ id: "t1", user_id: TEST_USER, exercise_id: TR.technique, tag: "rag", label: "RAG", mode: "added" });
    await ajouterAuCours.run(trainingCtx(w), { sujet: "RAG", texte: "RRF, k ≈ 60." });
    const q = await prochaine.run(trainingCtx(w), { competence: "RAG" });
    assert.equal(q.contexte.cours?.ajouts.at(-1)?.texte, "RRF, k ≈ 60.");
  });

  it("base sans la 227 : indisponible, rien d'écrit", async () => {
    const w = trainingDb({ withoutTables: ["subject_course_entry"] });
    w.db.subject_course = [course("rag", "RAG")];
    await assert.rejects(
      ajouterAuCours.run(trainingCtx(w), { sujet: "rag", texte: "x" }),
      (e: unknown) => e instanceof KairoError && e.code === "indisponible",
    );
  });
});

describe("outil creer_sujet", () => {
  it("crée un projet après confirmation ; refusé : rien ; annulable", async () => {
    const w = world();
    const refused = await creerSujet.run(trainingCtx(w, { confirmer: NO }), { nom: "Kairo", sorte: "projet" });
    assert.equal(refused.statut, "refusee");
    assert.equal(w.db.subject_course.length, 0);
    const out = await creerSujet.run(trainingCtx(w, { confirmer: YES }), { nom: "Kairo", sorte: "projet" });
    assert.equal(out.statut, "cree");
    assert.deepEqual(out.sujet, { cle: "kairo", titre: "Kairo", sorte: "projet" });
    assert.equal(w.db.subject_course[0]?.kind, "project");
    assert.equal(w.db.subject_course[0]?.body, "");
    assert.ok(out.annulation);
    await undo(w, out.annulation.jeton);
    assert.equal(w.db.subject_course.length, 0);
  });

  it("déjà là sous la même sorte : rien d'écrit ; sous une autre : la sorte change", async () => {
    const w = world();
    w.db.subject_course.push(course("biosynex", "Biosynex"));
    const same = await creerSujet.run(trainingCtx(w, { confirmer: YES }), { nom: "Biosynex" });
    assert.equal(same.statut, "deja_la");
    const moved = await creerSujet.run(trainingCtx(w, { confirmer: YES }), { nom: "Biosynex", sorte: "projet" });
    assert.equal(moved.statut, "modifie");
    assert.equal(w.db.subject_course[0]?.kind, "project");
  });
});

describe("outil relier_sujet", () => {
  it("pose une compétence de la personne sur des questions (titre gardé), une fois ; annulable", async () => {
    const w = world();
    const out = await relierSujet.run(trainingCtx(w, { confirmer: YES }), { sujet: "RAG", questions: [TR.technique, TR.fit] });
    assert.equal(out.statut, "relie");
    assert.equal(out.relies.length, 2);
    const tags = w.db.interview_tag.filter((t) => t.tag === "rag");
    assert.equal(tags.length, 2);
    assert.ok(tags.every((t) => t.label === "RAG" && t.mode === "added"));
    const again = await relierSujet.run(trainingCtx(w, { confirmer: YES }), { sujet: "rag", questions: [TR.technique] });
    assert.equal(again.statut, "deja_la");
    assert.ok(out.annulation);
    await undo(w, out.annulation.jeton);
    assert.equal(w.db.interview_tag.filter((t) => t.tag === "rag").length, 0);
  });

  it("une compétence du vocabulaire, sans titre ; retirer la marque retirée (les règles ne la reproposent plus)", async () => {
    const w = world();
    await relierSujet.run(trainingCtx(w, { confirmer: YES }), { sujet: "Fit & motivation", questions: [TR.fit] });
    const fit = w.db.interview_tag.find((t) => t.exercise_id === TR.fit && t.tag === "behavioral");
    assert.equal(fit?.label, null);
    const out = await relierSujet.run(trainingCtx(w, { confirmer: YES }), { sujet: "behavioral", questions: [TR.fit], retirer: true });
    assert.equal(out.statut, "retire");
    assert.equal(w.db.interview_tag.find((t) => t.exercise_id === TR.fit && t.tag === "behavioral")?.mode, "removed");
  });

  it("une question inconnue : refus, rien d'écrit", async () => {
    const w = world();
    await assert.rejects(
      relierSujet.run(trainingCtx(w, { confirmer: YES }), { sujet: "rag", questions: ["00000000-0000-4000-8000-000000000000"] }),
      (e: unknown) => e instanceof KairoError && e.code === "introuvable",
    );
    assert.equal(w.db.interview_tag.length, 0);
  });
});

describe("ajouter_exercices accepte des compétences", () => {
  it("chaque exercice ajouté porte ses compétences ; l'annulation les retire avec lui", async () => {
    const w = world();
    const out = await ajouterExercices.run(trainingCtx(w, { confirmer: YES }), {
      entretien_id: CAP.interviewAcme,
      exercices: [{ titre: "Évaluer un RAG : métriques", competences: ["RAG", "Fit & motivation"] }],
    });
    assert.equal(out.statut, "ajoute");
    const id = out.ajoutes[0]?.id;
    const tags = w.db.interview_tag.filter((t) => t.exercise_id === id).map((t) => [t.tag, t.label]);
    assert.deepEqual(tags.sort(), [
      ["behavioral", null],
      ["rag", "RAG"],
    ]);
    assert.ok(out.annulation);
    const undone = await undo(w, out.annulation.jeton);
    assert.equal(undone.statut, "annulee");
    assert.equal(w.db.interview_tag.filter((t) => t.exercise_id === id).length, 0);
    assert.equal(
      w.db.interview_exercise.some((e) => e.id === id),
      false,
    );
  });
});
