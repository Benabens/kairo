import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { interviewKind, planSync, type KairoState } from "../courses/sync-plan.ts";
import type { InterviewNote, SubjectNote } from "../courses/vault.ts";

const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const OPTS = { vault: "Brain", root: "Carrière", hash };

const rag: SubjectNote = {
  file: "Sujets/RAG.md",
  subject: "rag",
  label: "RAG (retrieval-augmented generation)",
  course: "Mon cours sur le RAG.",
  questions: [
    { block: "q-rag-01", title: "Décris l'architecture de ton RAG", quote: "can you give me details?", answered: "SharePoint → Graph.", missing: ["Dire que c'est en conception."], myVersion: null },
    { block: "q-rag-02", title: "Page mise à jour", quote: "how do you do CDC?", answered: "je ne sais pas", missing: ["delta query", "métadonnées"], myVersion: null },
  ],
};
const done: InterviewNote = {
  company: "D ONE",
  heldOn: "2026-11-24",
  title: "1 — vibe check",
  role: "Stage RAG",
  durationMinutes: 41,
  blocks: [
    { note: "RAG", block: "q-rag-01" },
    { note: "RAG", block: "q-rag-02" },
  ],
};
const URL1 = "obsidian://adv-uri?vault=Brain&filepath=Carri%C3%A8re%2FSujets%2FRAG.md&block=q-rag-01";
const URL2 = "obsidian://adv-uri?vault=Brain&filepath=Carri%C3%A8re%2FSujets%2FRAG.md&block=q-rag-02";

/** Kairo tel qu'au 24/11 : l'entretien D ONE et ses questions, rangées par Cowork avec la ligne-marqueur du cours. */
function kairoDone(): KairoState {
  return {
    interviews: [{ id: "iv-done", company: "D ONE", heldOn: "2026-11-24" }],
    exercises: [
      { id: "ex-1", interviewId: "iv-done", position: 2, importKey: null, toPractice: ["Ne pas ouvrir par « pas de métriques ».", "Cours : Obsidian › Carrière/Sujets/RAG ^q-rag-01"], courseSubject: null, courseUrl: null },
      { id: "ex-2", interviewId: "iv-done", position: 3, importKey: null, toPractice: ["Delta query.", "Cours : Obsidian › Carrière/Sujets/RAG ^q-rag-02"], courseSubject: null, courseUrl: null },
    ],
    courses: [],
  };
}

test("les questions déjà dans Kairo sont rattachées par leur ligne-marqueur, sans doublon : lien posé, marqueur retiré", () => {
  const plan = planSync({ subjects: [rag], interviews: [done] }, kairoDone(), OPTS);
  assert.deepEqual(plan.create, []);
  assert.deepEqual(plan.interviews, []);
  assert.deepEqual(plan.link, [
    { exerciseId: "ex-1", block: "q-rag-01", courseSubject: "rag", courseUrl: URL1, toPractice: ["Ne pas ouvrir par « pas de métriques »."] },
    { exerciseId: "ex-2", block: "q-rag-02", courseSubject: "rag", courseUrl: URL2, toPractice: ["Delta query."] },
  ]);
});

test("rejouée après coup, la synchro ne change rien (rattachement par le lien de cours posé)", () => {
  const k = kairoDone();
  k.exercises = k.exercises.map((e, i) => ({ ...e, toPractice: e.toPractice.slice(0, 1), courseSubject: "rag", courseUrl: [URL1, URL2][i] }));
  k.courses = [{ subject: "rag", body: "Mon cours sur le RAG.", syncedHash: hash("Mon cours sur le RAG.") }];
  const plan = planSync({ subjects: [rag], interviews: [done] }, k, OPTS);
  assert.deepEqual([plan.link, plan.create, plan.interviews], [[], [], []]);
  assert.deepEqual(plan.unchanged, ["q-rag-01", "q-rag-02"]);
  assert.deepEqual(plan.courses, [{ kind: "same", subject: "rag", label: rag.label }]);
});

test("une nouvelle question du vault est créée dans son entretien, avec ce qui manquait et ce que j'ai répondu", () => {
  const k = kairoDone();
  k.exercises = [k.exercises[0]];
  const plan = planSync({ subjects: [rag], interviews: [done] }, k, OPTS);
  assert.deepEqual(plan.create, [
    {
      block: "q-rag-02",
      interview: { id: "iv-done" },
      position: 3,
      title: "Page mise à jour",
      statement: "how do you do CDC?",
      toPractice: ["delta query", "métadonnées"],
      answer: "je ne sais pas",
      courseSubject: "rag",
      courseUrl: URL2,
      importKey: "vault:q-rag-02",
    },
  ]);
});

test("un entretien du vault absent de Kairo est créé (une fois), ses questions y vont", () => {
  const plan = planSync({ subjects: [rag], interviews: [done] }, { interviews: [], exercises: [], courses: [] }, OPTS);
  assert.deepEqual(plan.interviews, [
    { key: "vault:2026-11-24-d-one", company: "D ONE", heldOn: "2026-11-24", title: "1 — vibe check", role: "Stage RAG", durationMinutes: 41 },
  ]);
  assert.deepEqual(
    plan.create.map((c) => [c.block, c.interview, c.position]),
    [
      ["q-rag-01", { key: "vault:2026-11-24-d-one" }, 0],
      ["q-rag-02", { key: "vault:2026-11-24-d-one" }, 1],
    ],
  );
});

test("une question qu'aucune note d'entretien ne cite est signalée, jamais créée au hasard", () => {
  const plan = planSync({ subjects: [rag], interviews: [] }, { interviews: [], exercises: [], courses: [] }, OPTS);
  assert.deepEqual(plan.create, []);
  assert.equal(plan.warnings.length, 2);
  assert.match(plan.warnings[0], /q-rag-01.*aucune note d'entretien/);
});

test("un même bloc dans deux notes de sujet : signalé, aucune des deux n'est écrite", () => {
  const twin: SubjectNote = { ...rag, file: "Sujets/LLM.md", subject: "llm", questions: [rag.questions[0]] };
  const plan = planSync({ subjects: [rag, twin], interviews: [done] }, kairoDone(), OPTS);
  assert.deepEqual(plan.link.map((l) => l.block), ["q-rag-02"]);
  assert.ok(plan.warnings.some((w) => /q-rag-01/.test(w) && /deux notes/.test(w)));
});

test("le cours : créé s'il manque ; jamais d'écrasement d'un cours retouché dans Kairo (sauf --remplacer) ; un cours vide n'efface rien", () => {
  const k = kairoDone();
  assert.deepEqual(planSync({ subjects: [rag], interviews: [done] }, k, OPTS).courses, [
    {
      kind: "create",
      subject: "rag",
      label: rag.label,
      body: "Mon cours sur le RAG.",
      sourceUrl: "obsidian://adv-uri?vault=Brain&filepath=Carri%C3%A8re%2FSujets%2FRAG.md",
      hash: hash("Mon cours sur le RAG."),
    },
  ]);
  // Écrit par la dernière synchro, puis le vault a changé : mis à jour.
  k.courses = [{ subject: "rag", body: "Ancien.", syncedHash: hash("Ancien.") }];
  assert.equal(planSync({ subjects: [rag], interviews: [done] }, k, OPTS).courses[0].kind, "update");
  // Retouché dans Kairo depuis (empreinte différente) : conflit, Kairo gardé.
  k.courses = [{ subject: "rag", body: "Ancien + ajout de Claude.", syncedHash: hash("Ancien.") }];
  assert.equal(planSync({ subjects: [rag], interviews: [done] }, k, OPTS).courses[0].kind, "conflict");
  assert.equal(planSync({ subjects: [rag], interviews: [done] }, k, { ...OPTS, replace: true }).courses[0].kind, "update");
  // Cours écrit dans l'app (jamais synchronisé) : conflit aussi.
  k.courses = [{ subject: "rag", body: "Écrit dans l'app.", syncedHash: null }];
  assert.equal(planSync({ subjects: [rag], interviews: [done] }, k, OPTS).courses[0].kind, "conflict");
  // Vault vide : rien à pousser, le cours de Kairo reste.
  assert.deepEqual(planSync({ subjects: [{ ...rag, course: null }], interviews: [done] }, k, OPTS).courses, [
    { kind: "empty", subject: "rag", label: rag.label },
  ]);
});

test("vault vide et pas encore de cours dans Kairo : le cours est créé vide, avec le titre de la note (« Mon cours » nomme le sujet comme elle)", () => {
  const k = kairoDone();
  k.courses = [];
  assert.deepEqual(planSync({ subjects: [{ ...rag, course: null }], interviews: [done] }, k, OPTS).courses, [
    {
      kind: "create",
      subject: "rag",
      label: rag.label,
      body: "",
      sourceUrl: "obsidian://adv-uri?vault=Brain&filepath=Carri%C3%A8re%2FSujets%2FRAG.md",
      hash: hash(""),
    },
  ]);
  // Le vault se remplit ensuite : le cours vide de la synchro est mis à jour.
  k.courses = [{ subject: "rag", body: "", syncedHash: hash("") }];
  assert.equal(planSync({ subjects: [rag], interviews: [done] }, k, OPTS).courses[0].kind, "update");
  // Tant qu'il reste vide des deux côtés : à jour.
  assert.equal(planSync({ subjects: [{ ...rag, course: null }], interviews: [done] }, k, OPTS).courses[0].kind, "empty");
});

test("le type d'un entretien créé se lit dans le tour de la note, sinon « autre »", () => {
  assert.equal(interviewKind("1 — vibe check"), "phone_screen");
  assert.equal(interviewKind("Phone screen RH"), "phone_screen");
  assert.equal(interviewKind("2 — entretien technique"), "technical");
  assert.equal(interviewKind("Tour fit / comportemental"), "behavioral");
  assert.equal(interviewKind("Étude de cas"), "case_study");
  assert.equal(interviewKind("Final round (onsite)"), "final_round");
  assert.equal(interviewKind("Test en ligne HackerRank"), "online_test");
  assert.equal(interviewKind("1"), "other");
  assert.equal(interviewKind(null), "other");
});
