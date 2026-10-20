import { test } from "node:test";
import assert from "node:assert/strict";
import { catalogProblems } from "../prep/validate.ts";
import { CATALOG, commonGround, starterOf } from "../prep/catalog.ts";
import type { Catalog, CompanySheet, Source } from "../prep/types.ts";

const official: Source = { label: "Page carrières", url: "https://acme.example/careers", checkedOn: "2026-10-20", kind: "official" };
const forum: Source = { label: "Fil de discussion", url: "https://forum.example/t/1", checkedOn: "2026-10-20", kind: "candidates" };

const sheet = (over: Partial<CompanySheet> = {}): CompanySheet => ({
  key: "acme-capital",
  name: "Acme Capital",
  categoryKey: "multi-manager",
  aliases: ["Acme Capital", "Acme"],
  summary: "Fiche d'exemple.",
  facts: [],
  rounds: [
    { slug: "test-en-ligne", title: "Test en ligne", kind: "online_test", reliability: "official", summary: "Un test.", facts: [], sources: [official], practiceTags: ["pandas-market"] },
    { slug: "technique", title: "Entretien technique", kind: "technical", reliability: "candidates", summary: "Un entretien.", facts: [], sources: [forum], practiceTags: ["probability"] },
  ],
  resources: [],
  planSuggestions: [],
  ...over,
});

const catalog = (companies: CompanySheet[]): Catalog => ({
  categories: [{ key: "multi-manager", name: "Fonds multi-gérants", definition: "…", members: [{ key: "globex", name: "Globex", aliases: ["Globex"] }], practiceTags: [], planSuggestions: [] }],
  companies,
  exercises: [
    { key: "bars", title: "Barres", difficulty: "easy", tags: ["pandas-market"], summary: "", statement: "", rules: [], signature: "bars(t)", exampleTests: "def test_a():\n    pass\n", timeLimitMinutes: 20 },
    { key: "dice", title: "Dés", difficulty: "easy", tags: ["probability"], summary: "", statement: "", rules: [], signature: "p(n)", exampleTests: "def test_a():\n    pass\n", timeLimitMinutes: 10 },
  ],
});

const TODAY = "2026-10-20";

test("un catalogue où chaque affirmation officielle a sa source officielle datée ne pose aucun problème", () => {
  assert.deepEqual(catalogProblems(catalog([sheet()]), TODAY), []);
});

test("un tour dit officiel sans source officielle est refusé : un retour de candidat ne suffit pas", () => {
  const bad = sheet();
  bad.rounds[0] = { ...bad.rounds[0], sources: [forum] };
  assert.deepEqual(catalogProblems(catalog([bad]), TODAY), [
    "acme-capital:test-en-ligne : dit officiel sans source officielle.",
  ]);
});

test("une source sans adresse web, sans date, ou datée du futur est refusée", () => {
  const bad = sheet();
  bad.rounds[1] = {
    ...bad.rounds[1],
    sources: [
      { ...forum, url: "forum.example/t/1" },
      { ...forum, checkedOn: "20/10/2026" },
      { ...forum, checkedOn: "2026-12-01" },
    ],
  };
  assert.deepEqual(catalogProblems(catalog([bad]), TODAY), [
    "acme-capital:technique : source « Fil de discussion » sans adresse https.",
    "acme-capital:technique : source « Fil de discussion » sans date de consultation (AAAA-MM-JJ).",
    "acme-capital:technique : source « Fil de discussion » consultée dans le futur (2026-12-01).",
  ]);
});

test("une entreprise se reconnaît sans ambiguïté : clés et noms jamais partagés entre deux entreprises", () => {
  const twin = sheet({ key: "acme-two", name: "Acme Two", aliases: ["Acme Two", "ACME"] });
  assert.deepEqual(catalogProblems(catalog([sheet(), twin]), TODAY), [
    "« ACME » désigne deux entreprises (acme-capital, acme-two).",
  ]);
  assert.deepEqual(catalogProblems(catalog([sheet({ categoryKey: "inconnue" })]), TODAY), [
    "acme-capital : catégorie « inconnue » introuvable.",
  ]);
});

test("un fait officiel a sa source officielle ; un tour non officiel ne porte que des retours de candidats", () => {
  const bad = sheet();
  bad.rounds[0] = { ...bad.rounds[0], facts: [{ text: "Durée : 90 minutes.", reliability: "official", sources: [forum] }] };
  bad.rounds[1] = { ...bad.rounds[1], facts: [{ text: "Un quant de l'équipe.", reliability: "official", sources: [official] }] };
  assert.deepEqual(catalogProblems(catalog([bad]), TODAY), [
    "acme-capital:test-en-ligne : fait officiel sans source officielle (« Durée : 90 minutes. »).",
    "acme-capital:technique : fait officiel dans un tour non officiel (« Un quant de l'équipe. »).",
  ]);
  // Un retour de candidat peut n'avoir aucune source publique : il reste marqué comme tel.
  const ok = sheet();
  ok.rounds[1] = { ...ok.rounds[1], facts: [{ text: "Parfois un appel RH.", reliability: "candidates", sources: [] }] };
  assert.deepEqual(catalogProblems(catalog([ok]), TODAY), []);
});

test("un tour qu'on prépare a des exercices ; un tour en double est refusé", () => {
  const bad = sheet();
  bad.rounds.push({ ...bad.rounds[1], slug: "technique", practiceTags: ["market-making"] });
  assert.deepEqual(catalogProblems(catalog([bad]), TODAY), [
    "acme-capital:technique : tour en double.",
    "acme-capital:technique : aucun exercice pour « market-making ».",
  ]);
});

test("une clé d'exercice du catalogue ne prend jamais la forme réservée aux variantes privées (v-…)", () => {
  const c = catalog([sheet()]);
  c.exercises[0] = { ...c.exercises[0], key: "v-bars" };
  assert.deepEqual(catalogProblems(c, TODAY), [
    "v-bars : clé réservée aux exercices inventés sur le modèle des tiens (v-…).",
  ]);
});

test("un tour (hors l'issue) sans aucune source est refusé, même non officiel", () => {
  const bad = sheet();
  bad.rounds[1] = { ...bad.rounds[1], sources: [] };
  bad.rounds.push({ slug: "offre", title: "Offre", kind: "other", reliability: "candidates", final: true, summary: "L'issue.", facts: [], sources: [], practiceTags: [] });
  assert.deepEqual(catalogProblems(catalog([bad]), TODAY), ["acme-capital:technique : tour sans source."]);
});

test("ce qui est commun à une catégorie dit, type de tour par type de tour, chez combien c'est vérifié", () => {
  const second = sheet({ key: "initech", name: "Initech", aliases: ["Initech"] });
  second.rounds[1] = { ...second.rounds[1], reliability: "official", sources: [official] };
  const c = catalog([sheet(), second]);
  const { kinds } = commonGround(c.categories[0], c);
  // Le test en ligne est officiel dans les deux fiches ; l'entretien technique, dans une seule.
  assert.deepEqual(kinds, [
    { kind: "online_test", sheets: 2, official: 2 },
    { kind: "technical", sheets: 2, official: 1 },
  ]);
});

test("le catalogue livré ne pose aucun problème", () => {
  assert.deepEqual(catalogProblems(CATALOG, TODAY), []);
});

test("une entreprise se retrouve par son nom ou un alias déclaré, jamais par ressemblance", async () => {
  const { resolveCompany } = await import("../prep/catalog.ts");
  assert.equal(resolveCompany("Millennium Management LLC")?.key, "millennium");
  assert.equal(resolveCompany("  jane street ")?.sheet?.name, "Jane Street");
  // Sans fiche propre : elle hérite de sa catégorie.
  const point72 = resolveCompany("Point72 Asset Management");
  assert.deepEqual([point72?.key, point72?.sheet, point72?.category.key], ["point72", null, "multi-manager"]);
  for (const other of ["Millennium Partners", "Citadel Securities", "Jane", ""]) assert.equal(resolveCompany(other), null, other);
});

test("le code de départ d'un exercice inventé : le même texte que le script des variantes (témoin)", () => {
  // Même chaîne que STARTER dans scraper/tests/test_practice_variants.py.
  assert.equal(starterOf({ imports: ["import pandas as pd"], signature: "f(x)" }), "import pandas as pd\n\n\ndef f(x):\n    # Ton code ici\n    raise NotImplementedError\n");
});
