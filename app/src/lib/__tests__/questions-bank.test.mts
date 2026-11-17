import { test } from "node:test";
import assert from "node:assert/strict";
import {
  applyFilter,
  buildBank,
  facets,
  filterQuery,
  isCodeQuestion,
  listHref,
  neighbours,
  parseFilter,
  practiceSeries,
  sortBank,
  topicGroups,
  UNTAGGED,
  type BankInput,
} from "../questions/bank.ts";
import { EMPTY_FILTER, type InterviewRef, type QuestionSource } from "../questions/model.ts";
import { normalizeTag, profileTags, proposeTags, vocabularyKey } from "../questions/tags.ts";

// Questions INVENTÉES, sur le modèle des formes réelles : une question orale d'entretien, un
// exercice de test en ligne avec signature, une question de fit, une épreuve sans langage.
const oral: InterviewRef = { id: "i-oral", company: "Globex", kind: "technical", title: "Entretien technique", heldOn: "2026-10-27", language: null };
const oa: InterviewRef = { id: "i-oa", company: "Acme Capital", kind: "online_test", title: "OA", heldOn: "2026-10-20", language: "Python (pandas, numpy)" };
const games: InterviewRef = { id: "i-games", company: "Acme Capital", kind: "online_test", title: "Jeux", heldOn: "2026-10-19", language: null };
const fit: InterviewRef = { id: "i-fit", company: "Initech", kind: "behavioral", title: null, heldOn: "2026-09-01", language: null };

function ex(id: string, interviewId: string, position: number, title: string, more: Partial<QuestionSource> = {}): QuestionSource {
  return {
    id, interviewId, position, title, difficulty: null, format: null, summary: null, statement: null,
    rules: [], pitfalls: [], toPractice: [], signature: null, starterCode: null, oralPrompt: null, tests: null, ...more,
  };
}

const exercises: QuestionSource[] = [
  ex("q1", "i-oral", 0, "Can you introduce yourself?", { format: "Question orale · Introduction", statement: "Précision de lecture : PostgreSQL, C++ et Python." }),
  ex("q2", "i-oral", 1, "What are React hooks?", { format: "Question orale · React" }),
  ex("q3", "i-oral", 2, "What is the difference between C and C++?", { format: "Question orale · C/C++" }),
  ex("q4", "i-oral", 3, "What is the output of this pseudocode?", { format: "Lecture de code", starterCode: "print('x')\n" }),
  ex("q5", "i-oa", 0, "Clean the price tape", { format: "Implémentation", signature: "clean(prices: pd.DataFrame) -> pd.DataFrame", statement: "A market-making desk quotes three assets." }),
  ex("q6", "i-games", 0, "Zap game", { format: "Mini-jeux", summary: "Attention, réflexes." }),
  ex("q7", "i-fit", 0, "Tell me about a time you disagreed with a teammate", { statement: "Ils attendent un exemple avec SQL et Python." }),
];

function input(more: Partial<BankInput> = {}): BankInput {
  return { exercises, interviews: [oral, oa, games, fit], reviews: [], tagRows: [], answerCounts: { q2: 1 }, ...more };
}

const keys = (list: { key: string }[]) => list.map((t) => t.key);

test("les règles proposent une compétence avec sa raison, et seulement sur des mots sûrs", () => {
  assert.deepEqual(proposeTags({ title: "What are React hooks?", format: null, signature: null, summary: null, statement: null, language: null, kind: "technical" }), [
    { key: "react", reason: "mot « React » dans la question" },
  ]);
  const cpp = proposeTags({ title: "What is the difference between C and C++?", format: null, signature: null, summary: null, statement: null, language: null, kind: "technical" });
  assert.deepEqual(keys(cpp).sort(), ["c", "c++"]);
  // Le langage de l'épreuve propose ses langages et l'analyse de données (pandas, numpy).
  const data = proposeTags({ title: "Clean the price tape", format: null, signature: null, summary: null, statement: null, language: "Python (pandas, numpy)", kind: "online_test" });
  assert.deepEqual(data, [
    { key: "python", reason: "langage de l'épreuve : Python (pandas, numpy)" },
    { key: "data", reason: "langage de l'épreuve : Python (pandas, numpy)" },
  ]);
  // Une consigne qui CITE un langage ne fait pas une question de ce langage.
  assert.deepEqual(proposeTags({ title: "Explain your approach", format: null, signature: null, summary: null, statement: "I used Python and SQL.", language: null, kind: "technical" }), []);
  // Des mots courants ne font rien proposer (option, tableau, réseau, mémoire, ts d'un timestamp, l'article « des »).
  // « C » n'est lu que nommé comme un langage, jamais une lettre de partie (« partie c) »).
  const c = (title: string) => keys(proposeTags({ title, format: null, signature: null, summary: null, statement: null, language: null, kind: "technical" }));
  assert.deepEqual(c("Partie c) : la complexité"), ["algorithms"]);
  assert.deepEqual(c("Options a, b, c"), []);
  assert.deepEqual(c("Écrire un parser en C"), ["c"]);
  assert.deepEqual(c("C/C++ : pointeurs"), ["c++", "c"]);
  assert.deepEqual(proposeTags({ title: "Choisir une option du tableau réseau", format: null, signature: null, summary: "O(n) en mémoire", statement: "ts est un timestamp ; des cas limites", language: null, kind: "online_test" }), []);
});

test("une question de fit n'hérite pas des compétences techniques que sa consigne cite", () => {
  const bank = buildBank(input());
  const q1 = bank.find((q) => q.id === "q1")!;
  assert.deepEqual(keys(q1.tags), ["behavioral"]);
  const q7 = bank.find((q) => q.id === "q7")!;
  assert.deepEqual(q7.tags, [{ key: "behavioral", label: "Fit / comportemental", origin: "rule", reason: "type d'épreuve : entretien comportemental" }]);
});

test("la banque assemble chaque question avec son épreuve, son rang, son état par défaut et ses compétences", () => {
  const bank = buildBank(input());
  assert.deepEqual(bank.map((q) => q.id), ["q1", "q2", "q3", "q4", "q5", "q6", "q7"]);
  const q2 = bank[1];
  assert.equal(q2.interview.company, "Globex");
  assert.deepEqual([q2.rank, q2.of, q2.answerCount], [2, 4, 1]);
  assert.deepEqual(q2.review, { exerciseId: "q2", status: "to_review", reviewedAt: null, reviewCount: 0, modelAnswer: null, notes: null });
  assert.deepEqual(keys(bank.find((q) => q.id === "q4")!.tags), ["code-reading"]);
  assert.deepEqual(keys(bank.find((q) => q.id === "q5")!.tags).sort(), ["data", "finance", "python"]);
  // Une épreuve sans rien de reconnaissable : sans compétence (la personne en posera une).
  assert.deepEqual(bank.find((q) => q.id === "q6")!.tags, []);
});

test("la personne garde, retire et crée ses compétences ; une proposition retirée ne revient pas", () => {
  const bank = buildBank(input({
    tagRows: [
      { exerciseId: "q2", tag: "react", label: null, mode: "added" },
      { exerciseId: "q3", tag: "c", label: null, mode: "removed" },
      { exerciseId: "q3", tag: "systems", label: null, mode: "added" },
      { exerciseId: "q6", tag: "reflexes", label: "Réflexes", mode: "added" },
    ],
  }));
  const q2 = bank.find((q) => q.id === "q2")!;
  assert.deepEqual(q2.tags, [{ key: "react", label: "React", origin: "person", reason: "mot « React » dans la question" }]);
  const q3 = bank.find((q) => q.id === "q3")!;
  assert.deepEqual(q3.tags.map((t) => [t.key, t.origin]), [["c++", "rule"], ["systems", "person"]]);
  assert.deepEqual(keys(q3.removed), ["c"]);
  assert.deepEqual(bank.find((q) => q.id === "q6")!.tags, [{ key: "reflexes", label: "Réflexes", origin: "person", reason: null }]);
});

test("les compteurs mettent les compétences du profil en tête, même sans question", () => {
  const bank = buildBank(input());
  const f = facets(bank, profileTags(["Python", "C++", "PostgreSQL", "Haskell", "python"]));
  assert.equal(f.total, 7);
  // Un langage hors du vocabulaire garde son nom (la clé d'une compétence que la personne créerait).
  assert.deepEqual(f.mine.map((t) => [t.key, t.label, t.count]), [["c++", "C++", 1], ["python", "Python", 1], ["haskell", "Haskell", 0], ["sql", "SQL", 0]]);
  assert.ok(!f.others.some((t) => t.key === "python"));
  assert.deepEqual(f.others.slice(0, 1).map((t) => [t.key, t.count]), [["behavioral", 2]]);
  assert.equal(f.untagged, 1);
  assert.deepEqual(f.kinds.map((k) => [k.key, k.count]), [["technical", 4], ["online_test", 2], ["behavioral", 1]]);
  assert.deepEqual(f.companies.map((c) => [c.label, c.count]), [["Globex", 4], ["Acme Capital", 2], ["Initech", 1]]);
  assert.deepEqual(f.status.map((s) => [s.label, s.count]), [["À revoir", 7], ["En cours", 0], ["Maîtrisée", 0]]);
});

test("le compteur d'une compétence est celui de son groupe principal", () => {
  const bank = buildBank(input());
  const profile = profileTags(["Python", "C++"]);
  const counts = new Map(facets(bank, profile).mine.map((f) => [f.key, f.count]));
  const grouped = new Map(topicGroups(bank, new Set(profile.keys()), null).map((g) => [g.key, g.questions.length]));
  assert.equal(counts.get("c++"), grouped.get("c++"));
  assert.equal(counts.get("python"), grouped.get("python"));
});

test("filtrer par compétence, type d'épreuve, entreprise, état et texte", () => {
  const bank = buildBank(input({ reviews: [{ exerciseId: "q3", status: "mastered", reviewedAt: "2026-10-27T10:00:00Z", reviewCount: 2, modelAnswer: null, notes: null }] }));
  const ids = (f: Partial<typeof EMPTY_FILTER>) => applyFilter(bank, { ...EMPTY_FILTER, ...f }).map((q) => q.id);
  assert.deepEqual(ids({ tag: "c++" }), ["q3"]);
  assert.deepEqual(ids({ tag: UNTAGGED }), ["q6"]);
  assert.deepEqual(ids({ kind: "online_test" }), ["q5", "q6"]);
  assert.deepEqual(ids({ company: "  acme   CAPITAL " }), ["q5", "q6"]);
  assert.deepEqual(ids({ status: "mastered" }), ["q3"]);
  assert.deepEqual(ids({ q: "hooks reàct" }), ["q2"]);
  assert.deepEqual(ids({ q: "fit" }), ["q1", "q7"]);
});

test("la série d'entraînement prend les questions à revoir d'abord, puis la révision la plus ancienne", () => {
  const bank = buildBank(input({
    reviews: [
      { exerciseId: "q1", status: "learning", reviewedAt: "2026-10-20T10:00:00Z", reviewCount: 1, modelAnswer: null, notes: null },
      { exerciseId: "q2", status: "to_review", reviewedAt: "2026-10-26T10:00:00Z", reviewCount: 1, modelAnswer: null, notes: null },
      { exerciseId: "q3", status: "mastered", reviewedAt: "2026-10-01T10:00:00Z", reviewCount: 3, modelAnswer: null, notes: null },
      { exerciseId: "q4", status: "learning", reviewedAt: "2026-10-10T10:00:00Z", reviewCount: 1, modelAnswer: null, notes: null },
    ],
  }));
  assert.deepEqual(practiceSeries(bank, 10).map((q) => q.id), ["q5", "q6", "q7", "q2", "q4", "q1", "q3"]);
  assert.deepEqual(practiceSeries(bank, 2).map((q) => q.id), ["q5", "q6"]);
  assert.deepEqual(sortBank(bank, "review").slice(-1).map((q) => q.id), ["q3"]);
});

test("voisines, question de code, et le filtre dans l'adresse", () => {
  const bank = buildBank(input());
  assert.deepEqual([neighbours(bank, "q2").prev?.id, neighbours(bank, "q2").next?.id], ["q1", "q3"]);
  assert.deepEqual(neighbours(bank, "inconnue"), { prev: null, next: null });
  assert.equal(isCodeQuestion(bank.find((q) => q.id === "q4")!), true);
  assert.equal(isCodeQuestion(bank.find((q) => q.id === "q5")!), true);
  assert.equal(isCodeQuestion(bank.find((q) => q.id === "q2")!), false);
  assert.equal(isCodeQuestion({ starterCode: "int main() {}", signature: null, tests: null, interview: { ...oa, language: "C++" } }), false);
  // Des tests déjà écrits dans S'entraîner suffisent : même règle que la fiche d'un entretien (`hasCode`).
  assert.equal(isCodeQuestion({ starterCode: null, signature: null, tests: "def test_x():\n    assert True\n", interview: oral }), true);

  const parsed = parseFilter(new URLSearchParams("competence=c%2B%2B&type=technical&entreprise=Globex&etat=learning&q=hooks&tri=revoir"));
  assert.deepEqual(parsed, { filter: { space: null, tag: "c++", kind: "technical", company: "Globex", status: "learning", interview: null, q: "hooks" }, sort: "review" });
  assert.equal(filterQuery(parsed.filter, parsed.sort), "?competence=c%2B%2B&type=technical&entreprise=Globex&etat=learning&q=hooks&tri=revoir");
  // Une valeur inconnue est ignorée, jamais passée telle quelle à la base.
  assert.deepEqual(parseFilter({ competence: "DROP TABLE", type: "lunch", etat: "oublié" }).filter, EMPTY_FILTER);
  assert.equal(filterQuery(EMPTY_FILTER), "");
  // Par topic par défaut ; « Récentes » se dit dans l'adresse ; un entretien n'est lu que par son identifiant.
  assert.equal(parseFilter({}).sort, "topic");
  assert.equal(parseFilter({ tri: "recentes" }).sort, "recent");
  assert.equal(filterQuery(EMPTY_FILTER, "recent"), "?tri=recentes");
  const one = parseFilter({ entretien: "7D1F2A10-0000-4000-8000-000000000004" }).filter;
  assert.equal(one.interview, "7d1f2a10-0000-4000-8000-000000000004");
  assert.equal(filterQuery(one), "?entretien=7d1f2a10-0000-4000-8000-000000000004");
  assert.equal(parseFilter({ entretien: "Infosys" }).filter.interview, null);
});

test("par topic : chaque question une fois, sous sa compétence principale ; le profil d'abord, « sans compétence » à la fin", () => {
  const bank = buildBank(input());
  const groups = topicGroups(bank, new Set(["python", "sql"]), null);
  assert.deepEqual(
    groups.map((g) => [g.key, g.mine, g.questions.map((q) => q.id)]),
    [
      ["python", true, ["q5"]],
      ["behavioral", false, ["q1", "q7"]],
      ["c++", false, ["q3"]],
      ["code-reading", false, ["q4"]],
      ["react", false, ["q2"]],
      [UNTAGGED, false, ["q6"]],
    ],
  );
  assert.equal(groups.flatMap((g) => g.questions).length, bank.length);
  // Avec une compétence filtrée, c'est elle qui range.
  assert.deepEqual(topicGroups(applyFilter(bank, { ...EMPTY_FILTER, tag: "data" }), new Set(["python"]), "data").map((g) => g.key), ["data"]);
});

test("les questions d'un entretien : le filtre par entretien", () => {
  const bank = buildBank(input());
  assert.deepEqual(applyFilter(bank, { ...EMPTY_FILTER, interview: "i-oa" }).map((q) => q.id), ["q5"]);
});

test("un nom de compétence saisi devient une clé ; le vocabulaire reconnaît ses autres noms", () => {
  assert.equal(normalizeTag("  Système  Design "), "systeme-design");
  assert.equal(normalizeTag("C++"), "c++");
  assert.equal(normalizeTag("C#"), "c#");
  assert.equal(normalizeTag("---"), "");
  assert.equal(normalizeTag("Market making d'options"), "market-making-doptions");
  assert.equal(vocabularyKey("PostgreSQL"), "sql");
  assert.equal(vocabularyKey("cpp"), "c++");
  assert.equal(vocabularyKey("Programmation objet"), "oop");
  assert.equal(vocabularyKey("Haskell"), null);
});

test("chaque question a son espace (celui de la base, sinon la même règle) ; un espace se filtre et s'adresse", () => {
  const bank = buildBank(input());
  const spaceOfId = (id: string) => bank.find((q) => q.id === id)?.space;
  assert.equal(spaceOfId("q1"), "fit", "« introduce yourself »");
  assert.equal(spaceOfId("q2"), "technique");
  assert.equal(spaceOfId("q4"), "technique", "lecture de code : une question orale");
  assert.equal(spaceOfId("q5"), "code");
  assert.equal(spaceOfId("q7"), "fit");
  // La base a rangé autrement (la personne l'a déplacée) : c'est elle qui gagne.
  const moved = buildBank(input({ exercises: exercises.map((e) => (e.id === "q2" ? { ...e, space: "fit" as const, spaceBy: "person" as const } : e)) }));
  assert.equal(moved.find((q) => q.id === "q2")?.space, "fit");
  assert.equal(moved.find((q) => q.id === "q2")?.spaceBy, "person");
  assert.deepEqual(
    applyFilter(bank, { ...EMPTY_FILTER, space: "fit" }).map((q) => q.id).sort(),
    ["q1", "q7"],
  );
  const code = parseFilter({ espace: "code", competence: "python" }).filter;
  assert.equal(code.space, "code");
  assert.equal(filterQuery(code), "?espace=code&competence=python");
  assert.equal(listHref(code), "/entrainement/code?competence=python");
  assert.equal(listHref(EMPTY_FILTER), "/entrainement/questions");
  assert.equal(parseFilter({ espace: "quant" }).filter.space, null);
});

test("une question passée dans l'entraînement prend l'état du moteur", () => {
  const passage = (exerciseId: string, grade: 1 | 2 | 3 | 4, reviewedOn: string, dueOn: string, stability: number) => ({
    exerciseId, realKey: null, grade, reviewedOn, reviewedAt: `${reviewedOn}T10:00:00Z`, stability, difficulty: 5, dueOn,
  });
  const bank = buildBank(
    input({
      today: "2026-11-16",
      passages: [
        passage("q2", 3, "2026-11-10", "2026-11-14", 4), // revient : à revoir
        passage("q3", 4, "2026-11-15", "2026-12-20", 30), // mémoire qui tient : maîtrisée
        passage("q5", 3, "2026-11-15", "2026-11-20", 5), // en cours
      ],
    }),
  );
  const of = (id: string) => bank.find((q) => q.id === id)!;
  assert.equal(of("q2").review.status, "to_review");
  assert.equal(of("q2").training?.due, true);
  assert.equal(of("q3").review.status, "mastered");
  assert.equal(of("q3").training?.level, "mastered");
  assert.equal(of("q5").review.status, "learning");
  assert.equal(of("q5").training?.dueOn, "2026-11-20");
  assert.equal(of("q1").training, null, "jamais passée : l'état d'avant reste");
});
