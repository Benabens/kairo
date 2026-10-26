import { test } from "node:test";
import assert from "node:assert/strict";
import { QUESTION_BANK, practiceDeck, rankLines, roleFamily } from "../cv/interview.ts";
import { EMPTY_SHEET, editItem, setStory, type CvLine } from "../cv/sheet.ts";

const line = (id: string, kind: CvLine["kind"], text: string, parentId: string | null = null): CvLine => ({
  id,
  kind,
  section: null,
  parentId,
  text,
  sheet: EMPTY_SHEET,
});

// Un CV fictif.
const LINES: CvLine[] = [
  line("edu", "education", "Université du Léman — BSc Informatique · 2024 – 2027"),
  line("stage", "experience", "Atelier Rhône — Analyste de données (stage) · 2025"),
  line("b1", "bullet", "Automatisé le rapport hebdomadaire avec pandas et SQL", "stage"),
  line("carnet", "project", "Carnet — simulateur de carnet d'ordres en C++"),
  line("b2", "bullet", "Moteur d'appariement à faible latence, tests de charge", "carnet"),
  line("club", "activity", "Trésorière du club d'aviron"),
  line("skills", "skills", "Langages : Python, C++, SQL"),
];

test("la famille de poste se lit dans le titre, puis dans l'annonce", () => {
  assert.equal(roleFamily("Quantitative Trader Intern"), "quant");
  assert.equal(roleFamily("Summer Analyst — Market Making"), "quant");
  assert.equal(roleFamily("Data Scientist Intern"), "data");
  assert.equal(roleFamily("Machine Learning Engineer"), "data");
  assert.equal(roleFamily("LLM Research Intern"), "data");
  assert.equal(roleFamily("Stage en IA générative"), "data");
  assert.equal(roleFamily("Software Engineer Intern"), "swe");
  assert.equal(roleFamily("Stage développeur backend"), "swe");
  assert.equal(roleFamily("Stage", "Vous rejoindrez l'équipe de trading algorithmique."), "quant");
  assert.equal(roleFamily("Business Analyst"), "other");
});

test("les lignes les plus proches de l'annonce passent devant, avec les mots qu'elles partagent", () => {
  const ranked = rankLines(LINES, { title: "C++ Developer — Low Latency Trading", company: "Nordlys Capital", description: "Matching engine, latence, C++ moderne." }, { pinned: [], hidden: [] });
  assert.equal(ranked[0].lineId, "carnet");
  assert.ok(ranked[0].shared.includes("c++"));
  // Les compétences ne sont pas une histoire à raconter.
  assert.ok(!ranked.some((r) => r.lineId === "skills"));
});

test("une ligne épinglée passe devant ; une ligne écartée disparaît", () => {
  const ranked = rankLines(LINES, { title: "C++ Developer", company: "Nordlys", description: "" }, { pinned: ["club"], hidden: ["carnet"] });
  assert.equal(ranked[0].lineId, "club");
  assert.equal(ranked[0].pinned, true);
  assert.ok(!ranked.some((r) => r.lineId === "carnet"));
});

test("sans mot commun, les expériences et projets restent proposés comme histoires de base", () => {
  const ranked = rankLines(LINES, { title: "Business Analyst", company: "Vega", description: "Excel." }, { pinned: [], hidden: [] });
  assert.deepEqual(ranked.map((r) => r.lineId).slice(0, 2), ["stage", "carnet"]);
  assert.deepEqual(ranked[0].shared, []);
});

test("la banque a des questions communes et par famille, à clés uniques", () => {
  const keys = QUESTION_BANK.map((q) => q.key);
  assert.equal(new Set(keys).size, keys.length);
  for (const family of ["common", "quant", "swe", "data"]) assert.ok(QUESTION_BANK.some((q) => q.family === family), family);
  for (const key of keys) assert.match(key, /^[a-z0-9][a-z0-9_.-]{0,79}$/); // même forme que cv_answer.question_key
});

test("le paquet d'entraînement : « Parle-moi de toi », les histoires des lignes, leurs questions, la famille, puis les questions ajoutées", () => {
  let sheet = setStory(EMPTY_SHEET, "situation", "Un rapport fait à la main.");
  sheet = setStory(sheet, "result", "20 minutes au lieu de 4 h.");
  sheet = editItem(sheet, "questions", { id: "q1", kind: "technical", question: "Pourquoi pandas ?", answer: "Les données arrivaient en CSV." });
  const stage = { ...LINES[1], sheet };
  const deck = practiceDeck({
    lines: [stage],
    proposals: new Map(),
    all: [LINES[0], stage, ...LINES.slice(2)],
    family: "data",
    answers: { "common.parle-moi-de-toi": "Je suis en troisième année…" },
    mine: [{ id: "m1", text: "Pourquoi Nordlys ?", answer: "" }],
  });
  assert.equal(deck[0].key, "common.parle-moi-de-toi");
  assert.equal(deck[0].prepared, "Je suis en troisième année…");
  const story = deck.find((c) => c.key === "story:stage");
  assert.equal(story?.prepared, "Situation : Un rapport fait à la main.\nRésultat : 20 minutes au lieu de 4 h.");
  assert.equal(deck.find((c) => c.question === "Pourquoi pandas ?")?.prepared, "Les données arrivaient en CSV.");
  assert.ok(deck.some((c) => c.key.startsWith("data.")));
  assert.ok(!deck.some((c) => c.key.startsWith("quant.")));
  const mine = deck.find((c) => c.key === "mine:m1");
  assert.equal(mine?.prepared, null);
  assert.ok(deck.indexOf(mine!) > deck.indexOf(story!));
  assert.equal(new Set(deck.map((c) => c.key)).size, deck.length);
});

test("une histoire ou une réponse proposée sans source garde sa marque « à confirmer » dans le paquet", () => {
  const stage = { ...LINES[1] };
  const proposals = new Map([
    [
      "stage",
      {
        story: { result: { text: "Le rapport prend 15 minutes.", sources: [] } },
        figures: [],
        diagram: null,
        questions: [{ kind: "technical" as const, question: "Pourquoi pandas ?", answer: "Plus rapide de 30 %.", sources: [] }],
        pitfalls: [],
        dontClaim: [],
      },
    ],
  ]);
  const deck = practiceDeck({ lines: [stage], proposals, all: LINES, family: "data", answers: {}, mine: [] });
  assert.deepEqual(
    deck.filter((c) => c.lineId).map((c) => [c.question, c.proposed, c.toConfirm]),
    [
      ["Raconte-moi : Atelier Rhône — Analyste de données (stage) · 2025", true, true],
      ["Pourquoi pandas ?", true, true],
    ],
  );
});
