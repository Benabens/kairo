import { test } from "node:test";
import assert from "node:assert/strict";
import { cvMarkdown, interviewMarkdown } from "../cv/markdown.ts";
import { EMPTY_SHEET, editItem, setNotes, setStory, type CvLine, type Proposal } from "../cv/sheet.ts";

const stage: CvLine = {
  id: "stage",
  kind: "experience",
  section: "Expérience",
  parentId: null,
  text: "Atelier Rhône — Analyste de données (stage)\nLyon · 2025",
  sheet: editItem(setStory(setNotes(EMPTY_SHEET, "Équipe de 3."), "action", "J'ai écrit le script pandas."), "figures", {
    id: "f1",
    value: "20 minutes",
    what: "durée du rapport après",
    defend: "Mesuré sur quatre semaines.",
  }),
};
const b1: CvLine = { id: "b1", kind: "bullet", section: "Expérience", parentId: "stage", text: "Automatisé le rapport avec pandas, de 4 h à 20 minutes", sheet: EMPTY_SHEET };
const carnet: CvLine = { id: "carnet", kind: "project", section: "Projets", parentId: null, text: "Carnet — simulateur · carnet-sim.dev", sheet: EMPTY_SHEET };
const LINES = [stage, b1, carnet];
const proposals = new Map<string, Proposal | null>([
  [
    "b1",
    {
      story: { result: { text: "Le rapport prend 15 minutes.", sources: [{ ref: "b1", quote: "avec pandas" }] } },
      figures: [],
      diagram: { title: "Le rapport", mermaid: "flowchart LR\n  A[CSV] --> B[pandas] --> C[Rapport]", sources: [{ ref: "b1", quote: "pandas" }] },
      questions: [{ kind: "technical", question: "Pourquoi pandas ?", answer: "", sources: [] }],
      pitfalls: [{ avoid: "précision", say: "accuracy", why: "Le mot du métier." }],
      dontClaim: [{ text: "J'ai automatisé tout le service.", why: "Un rapport seulement." }],
    },
  ],
]);

test("l'export garde l'ordre du CV, les rubriques, et dit qui a écrit quoi", () => {
  const md = cvMarkdown(LINES, proposals, { today: "2026-10-20" });
  assert.ok(md.startsWith("# Mon CV — préparation aux entretiens\n"));
  assert.ok(md.indexOf("## Expérience") < md.indexOf("## Projets"));
  assert.ok(md.includes("### Atelier Rhône — Analyste de données (stage) · Lyon · 2025"));
  assert.ok(md.includes("- Ce que j'ai fait : J'ai écrit le script pandas."));
  assert.ok(md.includes("- Notes : Équipe de 3."));
  assert.ok(md.includes("- **20 minutes** — durée du rapport après. Pour le défendre : Mesuré sur quatre semaines."));
  // Une proposition du modèle se signale, et « à confirmer » quand un nombre n'a pas de source.
  assert.ok(md.includes("- Résultat (proposition, à confirmer : 15 sans source) : Le rapport prend 15 minutes."));
  assert.ok(md.includes("```mermaid\nflowchart LR\n  A[CSV] --> B[pandas] --> C[Rapport]\n```"));
  assert.ok(md.includes("- Ne dis pas « précision », dis « accuracy » — Le mot du métier. (proposition)"));
  assert.ok(md.includes("- [carnet-sim.dev](https://carnet-sim.dev) (lu dans le CV)"));
  // Rien d'autre que le CV : pas d'en-tête, pas d'identifiant interne.
  assert.ok(!md.includes("b1") && !md.includes("stage\n"));
});

test("pour un agent IA : la consigne de ne rien inventer vient en tête", () => {
  const md = cvMarkdown(LINES, proposals, { today: "2026-10-20", forAgent: true });
  const head = md.split("\n## ")[0];
  assert.match(head, /N'invente aucun fait ni aucun chiffre/);
  assert.match(head, /une question à la fois/);
});

test("la préparation d'un entretien s'exporte avec l'offre, les lignes choisies et les questions", () => {
  const md = interviewMarkdown({
    offer: { title: "Data Analyst Intern", company: "Nordlys Capital", description: "" },
    family: "data",
    lines: [b1],
    all: LINES,
    proposals,
    deck: [
      { key: "common.parle-moi-de-toi", question: "Parle-moi de toi.", kind: "behavioral", prepared: "Version courte.", proposed: false, toConfirm: false, hint: null, lineId: null },
      { key: "mine:m1", question: "Pourquoi Nordlys ?", kind: "behavioral", prepared: null, proposed: false, toConfirm: false, hint: null, lineId: null },
    ],
    today: "2026-10-20",
  });
  assert.ok(md.startsWith("# Entretien — Data Analyst Intern, Nordlys Capital\n"));
  assert.ok(md.includes("Famille de poste : Data et IA"));
  assert.ok(md.includes("### Automatisé le rapport avec pandas, de 4 h à 20 minutes"));
  assert.ok(md.includes("**Parle-moi de toi.**\nVersion courte."));
  assert.ok(md.includes("**Pourquoi Nordlys ?**\n_Pas encore de réponse préparée._"));
  const flagged = interviewMarkdown({
    offer: { title: "Data Analyst Intern", company: "Nordlys Capital", description: "" },
    family: "data",
    lines: [],
    all: LINES,
    proposals,
    deck: [{ key: "story:b1", question: "Raconte-moi : le rapport", kind: "behavioral", prepared: "Résultat : 15 minutes.", proposed: true, toConfirm: true, hint: null, lineId: "b1" }],
    today: "2026-10-20",
  });
  assert.ok(flagged.includes("Résultat : 15 minutes. _(proposition, à confirmer)_"));
});
