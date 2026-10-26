import { test } from "node:test";
import assert from "node:assert/strict";
import {
  EMPTY_SHEET,
  dismiss,
  editItem,
  keep,
  parseProposal,
  parseSheet,
  personText,
  removeItem,
  setNotes,
  setStory,
  sheetView,
  type CvLine,
  type Proposal,
} from "../cv/sheet.ts";

// Un CV fictif : une expérience et deux puces.
const entry: CvLine = { id: "e1", kind: "experience", section: "Expérience", parentId: null, text: "Atelier Rhône — Analyste de données (stage) · Lyon · 2025", sheet: EMPTY_SHEET };
const b1: CvLine = { id: "b1", kind: "bullet", section: "Expérience", parentId: "e1", text: "Automatisé le rapport hebdomadaire avec pandas, de 4 h à 20 minutes par semaine", sheet: EMPTY_SHEET };
const b2: CvLine = { id: "b2", kind: "bullet", section: "Expérience", parentId: "e1", text: "Présenté les résultats à 12 responsables régionaux", sheet: EMPTY_SHEET };
const LINES = [entry, b1, b2];

const proposal = (over: Partial<Proposal> = {}): Proposal => ({
  story: {},
  figures: [],
  diagram: null,
  questions: [],
  pitfalls: [],
  dontClaim: [],
  ...over,
});

test("le texte de la personne passe toujours devant la proposition", () => {
  const line = { ...b1, sheet: setStory(EMPTY_SHEET, "situation", "Le rapport se faisait à la main dans Excel.") };
  const view = sheetView(line, proposal({ story: { situation: { text: "Une autre situation.", sources: [] } } }), LINES);
  assert.equal(view.story.situation?.by, "you");
  assert.equal(view.story.situation?.value, "Le rapport se faisait à la main dans Excel.");
});

test("une proposition sourcée remplit une partie vide ; sans source vérifiée, elle est à confirmer", () => {
  const p = proposal({
    story: {
      action: { text: "J'ai écrit un script pandas qui fait le rapport en 20 minutes.", sources: [{ ref: "b1", quote: "avec pandas" }] },
      result: { text: "L'équipe a gagné du temps chaque semaine.", sources: [{ ref: "b1", quote: "une phrase absente" }] },
    },
  });
  const view = sheetView(b1, p, LINES);
  assert.equal(view.story.action?.by, "model");
  assert.equal(view.story.action?.by === "model" && view.story.action.grounding.toConfirm, false);
  assert.deepEqual(view.story.action?.by === "model" && view.story.action.grounding.sources.map((s) => s.ref), ["b1"]);
  assert.equal(view.story.result?.by === "model" && view.story.result.grounding.toConfirm, true);
  assert.equal(view.story.situation, null);
});

test("un nombre qu'aucune source ne contient rend la proposition à confirmer et se nomme", () => {
  const p = proposal({ story: { result: { text: "Le rapport tombait à 15 minutes.", sources: [{ ref: "b1", quote: "20 minutes par semaine" }] } } });
  const view = sheetView(b1, p, LINES);
  assert.ok(view.story.result?.by === "model");
  assert.equal(view.story.result.grounding.toConfirm, true);
  assert.deepEqual(view.story.result.grounding.missingNumbers, ["15"]);
  // Les notes de la personne sont une source : le même chiffre, écrit par elle, suffit.
  const noted = { ...b1, sheet: setNotes(EMPTY_SHEET, "La dernière semaine, 15 minutes seulement.") };
  const again = sheetView(noted, p, [entry, noted, b2]);
  assert.ok(again.story.result?.by === "model");
  assert.deepEqual(again.story.result.grounding.missingNumbers, []);
});

test("une ligne corrigée depuis la proposition la rend à confirmer (la citation n'y est plus)", () => {
  const p = proposal({ story: { action: { text: "J'ai utilisé pandas.", sources: [{ ref: "b1", quote: "avec pandas" }] } } });
  const edited = { ...b1, text: "Automatisé le rapport hebdomadaire en Python" };
  const view = sheetView(edited, p, [entry, edited, b2]);
  assert.ok(view.story.action?.by === "model");
  assert.equal(view.story.action.grounding.toConfirm, true);
});

test("garder une question proposée la donne à la personne, une seule fois, même après l'avoir modifiée", () => {
  const p = proposal({
    questions: [{ kind: "technical", question: "Pourquoi pandas plutôt que SQL ?", answer: "Les données arrivaient en CSV.", sources: [] }],
  });
  const first = sheetView(b1, p, LINES);
  assert.equal(first.questions.length, 1);
  assert.equal(first.questions[0].by, "model");
  let sheet = keep(EMPTY_SHEET, first.questions[0]);
  let view = sheetView({ ...b1, sheet }, p, LINES);
  assert.deepEqual(view.questions.map((q) => [q.by, q.value.question]), [["you", "Pourquoi pandas plutôt que SQL ?"]]);
  const mine = view.questions[0];
  assert.ok(mine.by === "you");
  sheet = editItem(sheet, "questions", { ...mine.value, question: "Pourquoi pandas ?" });
  view = sheetView({ ...b1, sheet }, p, LINES);
  assert.deepEqual(view.questions.map((q) => [q.by, q.value.question]), [["you", "Pourquoi pandas ?"]]);
  // Retirer sa question ne fait pas revenir la proposition déjà traitée.
  sheet = removeItem(sheet, "questions", mine.value.id);
  assert.equal(sheetView({ ...b1, sheet }, p, LINES).questions.length, 0);
});

test("écarter une proposition la cache ; une nouvelle proposition différente se montre", () => {
  const p1 = proposal({ pitfalls: [{ avoid: "précision", say: "accuracy", why: "Le mot anglais du métier." }] });
  const view = sheetView(b1, p1, LINES);
  const sheet = dismiss(EMPTY_SHEET, view.pitfalls[0].key);
  assert.equal(sheetView({ ...b1, sheet }, p1, LINES).pitfalls.length, 0);
  const p2 = proposal({ pitfalls: [{ avoid: "automatisé tout le service", say: "automatisé un rapport", why: "C'était un rapport." }] });
  assert.equal(sheetView({ ...b1, sheet }, p2, LINES).pitfalls.length, 1);
});

test("les liens écrits dans la ligne sont proposés ; ceux de la personne passent devant", () => {
  const line: CvLine = { id: "p1", kind: "project", section: "Projets", parentId: null, text: "Carnet — simulateur · carnet-sim.dev", sheet: EMPTY_SHEET };
  const view = sheetView(line, null, [line]);
  assert.deepEqual(view.links.map((l) => [l.by, l.value.url]), [["cv", "https://carnet-sim.dev"]]);
  const sheet = keep(EMPTY_SHEET, view.links[0]);
  const after = sheetView({ ...line, sheet }, null, [line]);
  assert.deepEqual(after.links.map((l) => [l.by, l.value.url]), [["you", "https://carnet-sim.dev"]]);
});

test("ce que la personne a écrit pour une ligne est une source (notes, histoire, chiffres)", () => {
  let sheet = setNotes(EMPTY_SHEET, "Deux camarades.");
  sheet = setStory(sheet, "result", "Rapport en 20 minutes.");
  sheet = editItem(sheet, "figures", { id: "f1", value: "12", what: "responsables", defend: "La liste de diffusion." });
  assert.equal(personText(sheet), "Deux camarades.\nRapport en 20 minutes.\n12 — responsables — La liste de diffusion.");
});

test("une fiche ou une proposition illisible se lit comme vide, bornée", () => {
  assert.deepEqual(parseSheet(null), EMPTY_SHEET);
  assert.deepEqual(parseSheet({ notes: 42, story: "x", questions: [{ nope: true }] }), EMPTY_SHEET);
  const long = parseSheet({ notes: "x".repeat(20_000) });
  assert.equal(long.notes.length, 6000);
  assert.equal(parseProposal("pas un objet"), null);
  const p = parseProposal({ story: { action: { text: "Fait.", sources: [{ ref: "b1", quote: "pandas" }, { ref: 3 }] } }, questions: "x" });
  assert.deepEqual(p?.story.action, { text: "Fait.", sources: [{ ref: "b1", quote: "pandas" }] });
  assert.deepEqual(p?.questions, []);
});

test("une source du profil candidat (vérifiée par le worker) compte, avec les nombres de sa citation seulement", () => {
  const p = proposal({
    story: {
      result: { text: "Une moyenne de 5.4.", sources: [{ ref: "profile", quote: "education.gpa : 5.4" }] },
      goal: { text: "Major de promotion, moyenne 5.9.", sources: [{ ref: "profile", quote: "education.school : Université du Léman" }] },
    },
  });
  const view = sheetView(b1, p, LINES);
  assert.ok(view.story.result?.by === "model" && view.story.goal?.by === "model");
  assert.equal(view.story.result.grounding.toConfirm, false);
  assert.deepEqual(view.story.goal.grounding.missingNumbers, ["5.9"]);
});
