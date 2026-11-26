import { test } from "node:test";
import assert from "node:assert/strict";
import {
  filterSubjects,
  questionState,
  subjectHref,
  subjectList,
  subjectOrder,
  subjectView,
  statsLine,
  trainHref,
  type SubjectCourse,
  type SubjectQuestionSource,
  type SubjectsInput,
} from "../subjects/model.ts";

const iv = (id: string, company: string, heldOn: string, kind: "technical" | "behavioral" = "technical") => ({
  id,
  company,
  kind,
  title: null,
  heldOn,
  language: null,
});

const q = (id: string, tags: string[], over: Partial<SubjectQuestionSource> = {}): SubjectQuestionSource => ({
  id,
  title: `Question ${id}`,
  tags: tags.map((key) => ({ key, label: key === "rag" ? "RAG" : key === "behavioral" ? "Fit / comportemental" : key })),
  training: null,
  interview: iv("iv1", "D ONE", "2026-11-20"),
  toPractice: [],
  ...over,
});

const course = (subject: string, over: Partial<SubjectCourse> = {}): SubjectCourse => ({
  subject,
  label: subject,
  body: "",
  origin: "app",
  sourceUrl: null,
  updatedAt: "2026-11-24T10:00:00Z",
  kind: "skill",
  ...over,
});

const input = (over: Partial<SubjectsInput> = {}): SubjectsInput => ({ questions: [], courses: [], ...over });

test("la liste : les cours écrits ∪ les compétences des questions, rangés en Compétences puis Projets", () => {
  const list = subjectList(
    input({
      questions: [q("a", ["rag", "python"]), q("b", ["rag"]), q("c", ["behavioral"])],
      courses: [course("rag", { label: "RAG (retrieval-augmented generation)" }), course("kairo", { label: "Kairo", kind: "project", body: "Mon CRM." })],
    }),
  );
  assert.deepEqual(
    list.skills.map((s) => [s.key, s.label, s.questions, s.course]),
    [
      ["rag", "RAG (retrieval-augmented generation)", 2, "empty"],
      ["behavioral", "Fit / comportemental", 1, "none"],
      ["python", "python", 1, "none"],
    ],
  );
  assert.deepEqual(
    list.projects.map((s) => [s.key, s.label, s.questions, s.course]),
    [["kairo", "Kairo", 0, "written"]],
  );
});

test("la ligne d'un sujet dit ses questions et l'état de son cours", () => {
  const list = subjectList(
    input({
      questions: [q("a", ["rag"]), q("b", ["rag"]), q("c", ["sql"])],
      courses: [course("rag"), course("biosynex", { kind: "project", label: "Biosynex", body: "x" }), course("ts", { body: "Les types." })],
    }),
  );
  const meta = Object.fromEntries([...list.skills, ...list.projects].map((s) => [s.key, s.meta]));
  assert.equal(meta.rag, "2 questions · Cours à écrire");
  assert.equal(meta.sql, "1 question · Pas de cours");
  assert.equal(meta.ts, "Cours écrit");
  assert.equal(meta.biosynex, "Aucune question reliée · Cours écrit");
});

test("dans une rubrique : les sujets qui ont un cours d'abord, puis les plus fournis, puis par nom", () => {
  const list = subjectList(
    input({
      questions: [q("a", ["zeta"]), q("b", ["zeta"]), q("c", ["alpha"]), q("d", ["beta"])],
      courses: [course("gamma", { label: "Gamma" })],
    }),
  );
  assert.deepEqual(
    list.skills.map((s) => s.key),
    ["gamma", "zeta", "alpha", "beta"],
  );
});

test("le libellé : celui du cours de la personne d'abord, sinon celui de la compétence", () => {
  const list = subjectList(
    input({
      questions: [q("a", ["behavioral"]), q("b", ["market-making"], { tags: [{ key: "market-making", label: "Market making" }] })],
      courses: [course("behavioral", { label: "Fit & motivation" })],
    }),
  );
  const labels = Object.fromEntries(list.skills.map((s) => [s.key, s.label]));
  assert.equal(labels.behavioral, "Fit & motivation");
  assert.equal(labels["market-making"], "Market making");
});

test("l'état de répétition d'une question : nouvelle, à revoir, faible, en cours, maîtrisée", () => {
  assert.equal(questionState(null), "new");
  assert.equal(questionState({ level: "learning", due: true }), "due");
  assert.equal(questionState({ level: "weak", due: false }), "weak");
  assert.equal(questionState({ level: "learning", due: false }), "learning");
  assert.equal(questionState({ level: "mastered", due: false }), "mastered");
});

test("la page d'un sujet : ses questions (récentes d'abord) avec leur état, et le compte par état", () => {
  const view = subjectView(
    input({
      questions: [
        q("old", ["rag"], { interview: iv("iv0", "Acme", "2026-09-01"), training: { level: "mastered", due: false } }),
        q("new", ["rag"], { interview: iv("iv1", "D ONE", "2026-11-20") }),
        q("due", ["rag"], { interview: iv("iv1", "D ONE", "2026-11-20"), training: { level: "weak", due: true } }),
        q("other", ["sql"]),
      ],
    }),
    "rag",
  );
  assert.ok(view);
  assert.deepEqual(
    view.questions.map((x) => [x.id, x.company, x.heldOn, x.state]),
    [
      ["new", "D ONE", "2026-11-20", "new"],
      ["due", "D ONE", "2026-11-20", "due"],
      ["old", "Acme", "2026-09-01", "mastered"],
    ],
  );
  assert.deepEqual(view.counts, { new: 1, due: 1, weak: 0, learning: 0, mastered: 1 });
});

test("ce qui t'a manqué : les « À retravailler » des questions du sujet, chacun avec sa question", () => {
  const view = subjectView(
    input({
      questions: [
        q("a", ["rag"], { title: "Architecture de ton RAG", toPractice: ["Ne pas ouvrir par « je n'ai pas de métriques »", "Dérouler le pipeline"] }),
        q("b", ["rag"], { title: "Mise à jour d'une page", toPractice: [] }),
        q("c", ["sql"], { toPractice: ["Hors sujet"] }),
      ],
    }),
    "rag",
  );
  assert.deepEqual(view!.missed, [
    { text: "Ne pas ouvrir par « je n'ai pas de métriques »", questionId: "a", questionTitle: "Architecture de ton RAG" },
    { text: "Dérouler le pipeline", questionId: "a", questionTitle: "Architecture de ton RAG" },
  ]);
});

test("les entretiens d'un sujet : déduits de ses questions, le plus récent d'abord, avec leur nombre", () => {
  const view = subjectView(
    input({
      questions: [
        q("a", ["rag"], { interview: iv("iv1", "D ONE", "2026-11-20") }),
        q("b", ["rag"], { interview: iv("iv1", "D ONE", "2026-11-20") }),
        q("c", ["rag"], { interview: iv("iv2", "Biosynex", "2026-10-02", "behavioral") }),
        q("d", ["sql"], { interview: iv("iv3", "Acme", "2026-11-25") }),
      ],
    }),
    "rag",
  );
  assert.deepEqual(
    view!.interviews.map((i) => [i.id, i.company, i.kind, i.heldOn, i.questions]),
    [
      ["iv1", "D ONE", "technical", "2026-11-20", 2],
      ["iv2", "Biosynex", "behavioral", "2026-10-02", 1],
    ],
  );
});

test("les ajouts au cours : ceux du sujet seulement, dans l'ordre où ils ont été écrits", () => {
  const view = subjectView(
    input({
      courses: [course("rag")],
      entries: [
        { id: "e2", subject: "rag", body: "Fusion des rangs.", origin: "mcp", createdAt: "2026-11-25T09:00:00Z" },
        { id: "e1", subject: "rag", body: "deltaLink.", origin: "app", createdAt: "2026-11-24T09:00:00Z" },
        { id: "e3", subject: "sql", body: "Autre.", origin: "app", createdAt: "2026-11-23T09:00:00Z" },
      ],
    }),
    "rag",
  );
  assert.deepEqual(
    view!.entries.map((e) => e.id),
    ["e1", "e2"],
  );
});

test("Mon CV : les lignes liées (dans l'ordre du CV, avec leur contexte) et celles qu'on peut encore relier", () => {
  const view = subjectView(
    input({
      courses: [course("rag")],
      cvLines: [
        { id: "l1", text: "AI Engineer, Biosynex", section: "Expérience", parentId: null, retired: false },
        { id: "l2", text: "Assistant RAG sur la doc interne", section: "Expérience", parentId: "l1", retired: false },
        { id: "l3", text: "Vieille ligne", section: "Projets", parentId: null, retired: true },
        { id: "l4", text: "Kairo, CRM de stage", section: "Projets", parentId: null, retired: false },
      ],
      cvLinks: [
        { subject: "rag", cvLineId: "l2" },
        { subject: "rag", cvLineId: "l3" },
        { subject: "rag", cvLineId: "gone" },
        { subject: "sql", cvLineId: "l4" },
      ],
    }),
    "rag",
  );
  assert.deepEqual(view!.lines, [
    { id: "l2", text: "Assistant RAG sur la doc interne", context: "AI Engineer, Biosynex", retired: false },
    { id: "l3", text: "Vieille ligne", context: "Projets", retired: true },
  ]);
  assert.deepEqual(
    view!.choices.map((c) => c.id),
    ["l1", "l4"],
  );
});

test("un sujet inconnu n'a pas de page ; un sujet sans question est une compétence par défaut", () => {
  const data = input({ questions: [q("a", ["rag"])] });
  assert.equal(subjectView(data, "nope"), null);
  const view = subjectView(data, "rag");
  assert.equal(view!.kind, "skill");
  assert.equal(view!.course, null);
  assert.equal(view!.courseState, "none");
});

test("la ligne d'état d'un sujet", () => {
  const data = input({
    questions: [q("a", ["rag"]), q("b", ["rag"], { training: { level: "learning", due: false } })],
    courses: [course("rag")],
  });
  assert.equal(statsLine(subjectView(data, "rag")!), "2 questions · 1 entretien · cours à écrire");
  const fresh = input({ questions: [q("a", ["rag"]), q("b", ["rag"])] });
  assert.equal(statsLine(subjectView(fresh, "rag")!), "2 questions, jamais travaillées · 1 entretien · pas de cours");
  const project = input({ courses: [course("kairo", { kind: "project", body: "x" })] });
  assert.equal(statsLine(subjectView(project, "kairo")!), "Aucune question reliée · cours écrit");
});

test("chercher un sujet : par son nom, sans accents ni casse ; l'ordre pour j / k suit les rubriques", () => {
  const list = subjectList(
    input({
      questions: [q("a", ["probability"], { tags: [{ key: "probability", label: "Probabilités" }] }), q("b", ["sql"], { tags: [{ key: "sql", label: "SQL" }] })],
      courses: [course("kairo", { kind: "project", label: "Kairo" })],
    }),
  );
  assert.deepEqual(
    filterSubjects(list, "probabilites").skills.map((s) => s.key),
    ["probability"],
  );
  assert.deepEqual(filterSubjects(list, "  ").skills.length, 2);
  assert.deepEqual(subjectOrder(list), ["probability", "sql", "kairo"]);
});

test("les adresses : la page d'un sujet, la série d'entraînement filtrée sur sa compétence", () => {
  assert.equal(subjectHref("c++"), "/competences/c%2B%2B");
  assert.equal(subjectHref("c#"), "/competences/c%23");
  assert.equal(trainHref("rag", 7), "/entrainement/serie?competence=rag&n=7");
  assert.equal(trainHref("rag", 80), "/entrainement/serie?competence=rag&n=50");
});
