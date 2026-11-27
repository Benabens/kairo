/**
 * Mon cours (224) : `prochaine_question` rend le cours du sujet de la question (son lien de cours,
 * sinon une de ses compétences) pour juger la réponse contre ce que la personne a écrit ;
 * `ecrire_cours` (solo) crée ou complète un cours, annulable 7 jours. Base sans la 224 : la séance
 * marche, sans cours.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { KairoError } from "../../core/errors.js";
import { TEST_USER } from "../../testing/context.js";
import { TR, trainingCtx, trainingDb } from "../../testing/training-db.js";
import { YES } from "../../testing/write-db.js";
import annuler from "./annuler.js";
import ecrire from "./ecrire-cours.js";
import prochaine from "./prochaine-question.js";

const NOTE = "obsidian://adv-uri?vault=Brain&filepath=Carri%C3%A8re%2FSujets%2FFit.md&block=q-fit-01";

function withCourses(opts: Parameters<typeof trainingDb>[0] = {}) {
  const w = trainingDb(opts);
  w.db.subject_course = [];
  return w;
}
const course = (subject: string, label: string, body: string, origin = "app") => ({
  id: globalThis.crypto.randomUUID(),
  user_id: TEST_USER,
  subject,
  label,
  body,
  origin,
  source_url: null,
  synced_hash: null,
  created_at: "2026-11-20T10:00:00Z",
  updated_at: "2026-11-20T10:00:00Z",
});
const write = (w: ReturnType<typeof trainingDb>, args: Parameters<typeof ecrire.run>[1]) => ecrire.run(trainingCtx(w), args);

describe("prochaine_question rend le cours de la question", () => {
  it("par son lien de cours : le texte de la personne, son titre, l'endroit de sa note", async () => {
    const w = withCourses();
    Object.assign(w.db.interview_exercise.find((e) => e.id === TR.fit) ?? {}, { course_subject: "behavioral", course_url: NOTE });
    w.db.subject_course.push(course("behavioral", "Fit & motivation", "## Pourquoi nous\n- **produit** d'abord", "vault"));
    const out = await prochaine.run(trainingCtx(w), {});
    assert.equal(out.question?.cle, TR.fit);
    assert.deepEqual(out.contexte.cours, {
      sujet: "behavioral",
      titre: "Fit & motivation",
      texte: "## Pourquoi nous\n- **produit** d'abord",
      origine: "vault",
      mis_a_jour_le: "2026-11-20",
      lien: NOTE,
      ajouts: [],
    });
    assert.match(out.consigne, /d'abord contre SON cours/);
    assert.match(out.consigne, /ecrire_cours/);
    assert.match(prochaine.render(out), /Son cours sur Fit & motivation/);
  });

  it("sans lien : le cours d'une de ses compétences ; pas encore écrit : le sujet, sans texte", async () => {
    const w = withCourses();
    // « processus et thread » : la compétence « systems » est proposée par les règles des questions.
    const served = [TR.fit];
    const before = await prochaine.run(trainingCtx(w), { espace: "technique", deja_servies: served });
    assert.equal(before.question?.cle, TR.technique, "la seule de tes questions techniques");
    assert.equal(before.contexte.cours?.sujet, "systems");
    assert.equal(before.contexte.cours?.texte, null);
    assert.match(prochaine.render(before), /Pas encore de cours/);
    w.db.subject_course.push(course("systems", "Systèmes", "Un thread partage la mémoire du processus."));
    const after = await prochaine.run(trainingCtx(w), { espace: "technique", deja_servies: served });
    assert.equal(after.contexte.cours?.texte, "Un thread partage la mémoire du processus.");
  });

  it("base sans la 224 : la séance marche, sans cours", async () => {
    const w = trainingDb({ withoutTables: ["subject_course"] });
    const out = await prochaine.run(trainingCtx(w), {});
    assert.equal(out.statut, "question");
    assert.equal(out.contexte.cours, null);
  });
});

describe("outil ecrire_cours (solo)", () => {
  it("crée le cours d'un sujet nommé comme la personne le nomme, sans demander, annulable", async () => {
    const w = withCourses();
    const out = await write(w, { sujet: "Fit & motivation", texte: "Finir par pourquoi eux." });
    assert.equal(out.statut, "cree");
    // « Fit & motivation » est un autre nom de la compétence Fit / comportemental (227).
    assert.deepEqual(out.sujet, { cle: "behavioral", titre: "Fit / comportemental" });
    assert.equal(w.db.subject_course.length, 1);
    assert.equal(w.db.subject_course[0]?.origin, "mcp");
    assert.ok(out.annulation);
    const undone = await annuler.run(trainingCtx(w, { confirmer: YES }), { jeton: out.annulation.jeton });
    assert.equal(undone.statut, "annulee");
    assert.equal(w.db.subject_course.length, 0);
  });

  it("ajoute à la fin d'un cours repris du vault (et le dit) ; annuler le remet comme avant", async () => {
    const w = withCourses();
    w.db.subject_course.push(course("rag", "RAG", "Le retrieval d'abord.", "vault"));
    const out = await write(w, { sujet: "RAG", texte: "- le reranking coupe le bruit" });
    assert.equal(out.statut, "complete");
    assert.equal(out.repris_du_vault, true);
    assert.match(out.message, /reporte l'ajout dans ta note/);
    assert.equal(w.db.subject_course[0]?.body, "Le retrieval d'abord.\n\n- le reranking coupe le bruit");
    assert.ok(out.annulation);
    await annuler.run(trainingCtx(w, { confirmer: YES }), { jeton: out.annulation.jeton });
    assert.equal(w.db.subject_course[0]?.body, "Le retrieval d'abord.");
    assert.equal(w.db.subject_course[0]?.origin, "vault");
  });

  it("remplacer réécrit ; le même texte rejoué : rien d'écrit ; sujet illisible ou sans abonnement : refusé", async () => {
    const w = withCourses();
    w.db.subject_course.push(course("rag", "RAG", "Ancien."));
    assert.equal((await write(w, { sujet: "rag", texte: "Nouveau.", mode: "remplacer" })).statut, "remplace");
    assert.equal(w.db.subject_course[0]?.body, "Nouveau.");
    assert.equal((await write(w, { sujet: "rag", texte: "Nouveau.", mode: "remplacer" })).statut, "deja_la");
    await assert.rejects(write(w, { sujet: "!!!", texte: "x" }), (e) => e instanceof KairoError && e.code === "entree_invalide");
    const p = withCourses({ access: false });
    await assert.rejects(write(p, { sujet: "RAG", texte: "x" }), (e) => e instanceof KairoError && e.code === "acces_inactif");
    assert.equal(p.db.subject_course.length, 0);
  });

  it("base sans la 224 : indisponible, dit clairement", async () => {
    const w = trainingDb({ withoutTables: ["subject_course"] });
    await assert.rejects(write(w, { sujet: "RAG", texte: "x" }), (e) => e instanceof KairoError && e.code === "indisponible");
  });
});
