import { test } from "node:test";
import assert from "node:assert/strict";
import { planImport } from "../interviews/import.ts";
import { CODE_FILES as code, exported } from "./interviews-fixture.mts";

function plan() {
  const res = planImport(exported(), code);
  assert.equal(res.ok, true, res.ok ? "" : res.error);
  if (!res.ok) throw new Error(res.error);
  return res.plan;
}

test("un test exporté devient un entretien « test en ligne », en attente de résultat", () => {
  assert.deepEqual(plan().interview, {
    importKey: "acme-codearena-2026-03-02",
    company: "Acme Capital",
    role: null,
    title: "Order Book Assessment",
    kind: "online_test",
    heldOn: "2026-03-02",
    platform: "CodeArena · Sandbox",
    language: "Python (pandas, numpy)",
    durationMinutes: null,
    outcome: "pending",
    notes: "Noms visibles sur les captures.\nDeux exercices photographiés.",
    takeaways: null,
  });
});

test("un entretien oral : « ce que j'en retiens » et une réponse en prose (langage `text`) passent l'import", () => {
  const res = planImport(
    {
      schema_version: 1,
      assessment: { id: "oral-1", company: "Globex", date: "2026-10-12", kind: "technical", takeaways: "  Revoir les hooks.  " },
      exercises: [{ id: "q1", title: "What are React hooks?", responses: [{ id: "r1", kind: "Ce que j'ai répondu", language: "Text", body: "Des fonctions de React." }] }],
    },
    {},
  );
  assert.ok(res.ok);
  assert.equal(res.plan.interview.kind, "technical");
  assert.equal(res.plan.interview.takeaways, "Revoir les hooks.");
  assert.deepEqual(res.plan.answers.map((a) => [a.language, a.code]), [["text", "Des fonctions de React.\n"]]);
  // Sans langage dit, la réponse garde celui par défaut de la base.
  assert.ok(plan().answers.every((a) => a.language === null));
});

test("les exercices gardent leur ordre, leur consigne et leurs règles ; la difficulté est normalisée", () => {
  const [first, second] = plan().exercises;
  assert.deepEqual(first, {
    importKey: "acme-codearena-2026-03-02:01-merge-books",
    position: 0,
    title: "Merge Books",
    difficulty: "medium",
    format: "Implémentation",
    summary: "Fusionner deux carnets triés.",
    statement: "Merge Books\n\nImplement merge_books(bids, asks).",
    rules: ["Garder l'ordre de prix.", "Pas de doublon."],
    pitfalls: ["Les quantités nulles disparaissent."],
    toPractice: ["Carnets vides."],
    signature: "merge_books(bids: list, asks: list) -> list",
    starterCode: null,
    oralPrompt: null,
  });
  assert.equal(second.position, 1);
  assert.equal(second.difficulty, "hard");
  assert.equal(second.oralPrompt, "Walk me through your solution.");
  assert.equal(second.signature, null);
});

test("une réponse prend le code de son fichier, sinon celui de son texte ; une réponse vide est écartée", () => {
  const { answers, warnings } = plan();
  assert.deepEqual(
    answers.map((a) => [a.importKey, a.exerciseKey, a.label, a.code, a.note, a.recordedAt]),
    [
      ["acme-codearena-2026-03-02:answer:r-1", "acme-codearena-2026-03-02:01-merge-books", "Réponse archivée",
        "def merge_books(bids, asks):\n    return sorted(bids + asks)\n", "Non validée.", "2026-03-02T09:06:04.529Z"],
      ["acme-codearena-2026-03-02:answer:r-2", "acme-codearena-2026-03-02:01-merge-books", "Brouillon", "x = 1\n", null, null],
      ["acme-codearena-2026-03-02:answer:02-spread-visible", "acme-codearena-2026-03-02:02-spread", "Code visible sur les captures",
        "def spread(x):\n    return 2 * x\n", "Transcrit des captures.", null],
    ],
  );
  assert.ok(warnings.some((w) => w.includes("r-3")), warnings.join("\n"));
});

test("seules les images du dossier images/ sont envoyées, chacune à son exercice", () => {
  const { files, warnings } = plan();
  assert.deepEqual(
    files.map((f) => [f.importKey, f.exerciseKey, f.path, f.mime, f.caption, f.capturedAt, f.position]),
    [
      ["acme-codearena-2026-03-02:file:p-1", "acme-codearena-2026-03-02:01-merge-books", "images/01-merge-books-01.jpg", "image/jpeg", "Énoncé", "2026-03-02T09:05:02.061Z", 0],
      ["acme-codearena-2026-03-02:file:p-4", "acme-codearena-2026-03-02:02-spread", "images/02-spread-01.png", "image/png", "Explication", null, 0],
    ],
  );
  assert.equal(files[0].sha256, "a".repeat(64));
  assert.ok(warnings.some((w) => w.includes("../secret.jpg")));
  assert.ok(warnings.some((w) => w.includes("images/notes.pdf")));
});

test("les ressources sont des liens web, une seule fois chacune", () => {
  const { resources, warnings } = plan();
  assert.deepEqual(resources, [
    { importKey: "acme-codearena-2026-03-02:resource:docs", title: "Documentation pandas", url: "https://pandas.pydata.org/docs/", note: null, position: 0 },
  ]);
  assert.ok(warnings.some((w) => w.includes("CodeArena")));
});

test("un résultat connu est repris, une base d'une autre forme est refusée", () => {
  const passed = exported();
  (passed.assessment as { result: unknown }).result = "passed";
  const res = planImport(passed, code);
  assert.equal(res.ok && res.plan.interview.outcome, "passed");
  assert.deepEqual(planImport({ schema_version: 2 }, {}), { ok: false, error: "Base d'entretiens de version inconnue (2) : seule la version 1 est lue." });
  const nameless = exported();
  nameless.assessment.company = "  ";
  assert.deepEqual(planImport(nameless, code), { ok: false, error: "L'entretien n'a pas de nom d'entreprise." });
});
