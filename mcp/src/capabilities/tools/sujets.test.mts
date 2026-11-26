/**
 * Mes compétences (227) : les compétences d'une question portent le titre que la personne leur a
 * donné ; `prochaine_question` et `ou_j_en_suis` se filtrent par compétence ; le cours d'une
 * question rend ses ajouts datés.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { TEST_USER } from "../../testing/context.js";
import { TR, trainingCtx, trainingDb } from "../../testing/training-db.js";
import ouJenSuis from "./ou-j-en-suis.js";
import prochaine from "./prochaine-question.js";

const tag = (exercise_id: string, t: string, label: string | null = null, mode = "added") => ({
  id: globalThis.crypto.randomUUID(),
  user_id: TEST_USER,
  exercise_id,
  tag: t,
  label,
  mode,
  created_at: "2026-11-24T10:00:00Z",
});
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
  // La question technique parle de RAG : compétence créée par la personne (hors vocabulaire).
  w.db.interview_tag.push(tag(TR.technique, "rag", "RAG"));
  return w;
}

describe("les compétences d'une question, sous le titre de la personne", () => {
  it("le titre de son cours d'abord, sinon celui qu'elle a donné à la compétence — jamais la clé", async () => {
    const w = world();
    const before = await prochaine.run(trainingCtx(w), { espace: "technique" });
    assert.equal(before.question?.cle, TR.technique);
    assert.ok(before.question?.competences.includes("RAG"), before.question?.competences.join(", "));
    w.db.subject_course.push(course("rag", "RAG (retrieval-augmented generation)"));
    const after = await prochaine.run(trainingCtx(w), { espace: "technique" });
    assert.ok(after.question?.competences.includes("RAG (retrieval-augmented generation)"));
    assert.ok(!after.question?.competences.includes("rag"));
  });

  it("prochaine_question se limite à une compétence nommée comme la personne la nomme", async () => {
    const w = world();
    const out = await prochaine.run(trainingCtx(w), { competence: "RAG" });
    assert.equal(out.question?.cle, TR.technique);
    assert.equal(out.reste.nouvelles, 0, "une seule question porte RAG");
    const none = await prochaine.run(trainingCtx(w), { competence: "Kubernetes" });
    assert.equal(none.statut, "rien");
  });

  it("ou_j_en_suis : par compétence sous son titre, et filtrable par compétence", async () => {
    const w = world();
    w.db.subject_course.push(course("rag", "RAG (retrieval-augmented generation)"));
    const all = await ouJenSuis.run(trainingCtx(w), {});
    assert.ok(all.par_competence.some((c) => c.competence === "RAG (retrieval-augmented generation)" && c.questions === 1));
    const one = await ouJenSuis.run(trainingCtx(w), { competence: "rag" });
    assert.equal(one.total.questions, 1);
  });
});

describe("le cours d'une question rend ses ajouts datés", () => {
  it("les ajouts suivent le cours, du plus ancien au plus récent, avec leur date", async () => {
    const w = world();
    w.db.subject_course.push(course("rag", "RAG", "Le retrieval puis la génération."));
    w.db.subject_course_entry.push(
      {
        id: globalThis.crypto.randomUUID(),
        user_id: TEST_USER,
        subject: "rag",
        body: "RRF, k ≈ 60.",
        origin: "mcp",
        created_at: "2026-11-25T09:00:00Z",
        updated_at: "2026-11-25T09:00:00Z",
      },
      {
        id: globalThis.crypto.randomUUID(),
        user_id: TEST_USER,
        subject: "rag",
        body: "Delta query + deltaLink.",
        origin: "app",
        created_at: "2026-11-24T09:00:00Z",
        updated_at: "2026-11-24T09:00:00Z",
      },
    );
    const out = await prochaine.run(trainingCtx(w), { competence: "rag" });
    assert.equal(out.contexte.cours?.sujet, "rag");
    assert.deepEqual(out.contexte.cours?.ajouts, [
      { le: "2026-11-24", texte: "Delta query + deltaLink.", par: "la personne" },
      { le: "2026-11-25", texte: "RRF, k ≈ 60.", par: "Claude" },
    ]);
    assert.match(prochaine.render(out), /Ajout du 2026-11-24/);
  });

  it("base sans la 227 : le cours, sans ajouts", async () => {
    const w = trainingDb({ withoutTables: ["subject_course_entry"] });
    w.db.subject_course = [course("rag", "RAG", "Texte.")];
    w.db.interview_tag.push(tag(TR.technique, "rag", "RAG"));
    const out = await prochaine.run(trainingCtx(w), { competence: "rag" });
    assert.equal(out.contexte.cours?.texte, "Texte.");
    assert.deepEqual(out.contexte.cours?.ajouts, []);
  });
});
