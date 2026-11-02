import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { addManual, adaptedVersion, choose, chooseInConflict, conflictsOf, contactsOf, decide, digestOf, effectiveCorrections, isDecided, itemTray, lineMarks, objectionsByLine, panelItems, parseAdaptation, progressOf, readyToKeep, restoreLine, sameShare, sectionsOf, settle, sortItems, stillUnsourced, trayOf, verdictsOf, wordDiff, type BaseLine, type Objection } from "../cv/adapt.ts";

/** Le CV de base copié au moment du jury (fictif). */
const BASE: BaseLine[] = [
  { id: "ed", position: 0, kind: "education", section: "Education", parentId: null, text: "Université du Léman · Expected Graduation: 2028" },
  { id: "xp", position: 1, kind: "experience", section: "Experience", parentId: null, text: "Atelier Rhône, Data Analyst Intern · 2025" },
  { id: "xp1", position: 2, kind: "bullet", section: "Experience", parentId: "xp", text: "Automated the weekly report with pandas" },
  { id: "xp2", position: 3, kind: "bullet", section: "Experience", parentId: "xp", text: "Presented results to 12 managers" },
  { id: "pr", position: 4, kind: "project", section: "Projects", parentId: null, text: "Carnet — order-book simulator in C++" },
  { id: "pr1", position: 5, kind: "bullet", section: "Projects", parentId: "pr", text: "Matching engine with price-time priority" },
  { id: "pq", position: 6, kind: "project", section: "Projects", parentId: null, text: "Queue simulator — Python" },
  { id: "sk", position: 7, kind: "skills", section: "Skills", parentId: null, text: "Languages: Python, SQL" },
];

const obj = (id: string, line: string | null, correction: Objection["correction"], over: Partial<Objection> = {}): Objection => ({
  id,
  line,
  severity: "important",
  judges: ["ats"],
  reasons: [{ judge: "ats", reason: "Une raison." }],
  correction,
  ...over,
});
const rewrite = (text: string, unsourced: string[] = []) => ({ action: "rewrite" as const, text, unsourced, from: {} });
const texts = (lines: { id: string; text: string }[]) => lines.map((l) => `${l.id}:${l.text}`);

test("rien n'est appliqué sans décision : une Correction gardée change la ligne, écartée ou sans décision non", () => {
  const objections = [obj("o1", "xp2", rewrite("Presented weekly results to 12 managers")), obj("o2", "xp1", rewrite("Built a pandas report")), obj("o3", "sk", { action: "remove" })];
  const version = adaptedVersion(BASE, effectiveCorrections({ objections, requestCorrections: [], decisions: { o1: { choice: "keep" }, o3: { choice: "dismiss" } }, manual: [] }));
  assert.deepEqual(texts(version).slice(1, 4), ["xp:Atelier Rhône, Data Analyst Intern · 2025", "xp1:Automated the weekly report with pandas", "xp2:Presented weekly results to 12 managers"]);
  assert.equal(version.find((l) => l.id === "xp2")?.change, "rewrite");
  assert.ok(version.some((l) => l.id === "sk"));
});

test("modifier : c'est le texte de la personne qui entre, pas celui du Juge", () => {
  const objections = [obj("o1", "xp2", rewrite("Presented weekly results to 12 managers"))];
  const version = adaptedVersion(BASE, effectiveCorrections({ objections, requestCorrections: [], decisions: { o1: { choice: "edit", text: "Presented monthly results to 12 managers" } }, manual: [] }));
  assert.equal(version.find((l) => l.id === "xp2")?.text, "Presented monthly results to 12 managers");
});

test("à confirmer : garder demande « Je confirme », sinon la Correction n'entre pas", () => {
  const unsure = obj("o1", "pr1", rewrite("Matching engine with price-time priority, Kubernetes", ["Kubernetes"]));
  assert.equal(readyToKeep(unsure, { choice: "keep" }), false);
  assert.equal(readyToKeep(unsure, { choice: "keep", confirmed: true }), true);
  const notConfirmed = effectiveCorrections({ objections: [unsure], requestCorrections: [], decisions: { o1: { choice: "keep" } }, manual: [] });
  assert.deepEqual(notConfirmed, []);
  const confirmed = effectiveCorrections({ objections: [unsure], requestCorrections: [], decisions: { o1: { choice: "keep", confirmed: true } }, manual: [] });
  assert.equal(adaptedVersion(BASE, confirmed).find((l) => l.id === "pr1")?.text, "Matching engine with price-time priority, Kubernetes");
  // Modifiée par la personne : son texte, sans le mot en cause, n'a plus rien à confirmer…
  assert.equal(readyToKeep(unsure, { choice: "edit", text: "Matching engine with price-time priority" }), true);
  // … mais garder le texte du Juge tel quel par « Modifier » ne contourne pas « Je confirme » (revue du 21/10).
  const same = "Matching engine with price-time priority, Kubernetes";
  assert.deepEqual(stillUnsourced(unsure, same), ["Kubernetes"]);
  assert.deepEqual(stillUnsourced(unsure, "Matching engine, kubernetes-based"), ["Kubernetes"]);
  assert.equal(readyToKeep(unsure, { choice: "edit", text: same }), false);
  assert.equal(readyToKeep(unsure, { choice: "edit", text: same, confirmed: true }), true);
});

test("retirer une entrée retire ses puces ; retirer une puce ne touche qu'elle", () => {
  const version = adaptedVersion(BASE, [{ line: "pr", correction: { action: "remove" } }, { line: "xp1", correction: { action: "remove" } }]);
  assert.deepEqual(version.map((l) => l.id), ["ed", "xp", "xp2", "pq", "sk"]);
  assert.deepEqual(version.map((l) => l.position), [0, 1, 2, 3, 4]);
});

test("déplacer : une puce parmi les siennes, une entrée dans sa rubrique (avec ses puces), une rubrique avant une autre", () => {
  const bullet = adaptedVersion(BASE, [{ line: "xp2", correction: { action: "move", before: "xp1", after: null, scope: "line" } }]);
  assert.deepEqual(bullet.map((l) => l.id).slice(1, 4), ["xp", "xp2", "xp1"]);
  assert.equal(bullet.find((l) => l.id === "xp2")?.change, "move");
  const entry = adaptedVersion(BASE, [{ line: "pq", correction: { action: "move", before: "pr", after: null, scope: "line" } }]);
  assert.deepEqual(entry.map((l) => l.id).slice(4, 7), ["pq", "pr", "pr1"]);
  const section = adaptedVersion(BASE, [{ line: "pr", correction: { action: "move", before: "xp", after: null, scope: "section" } }]);
  assert.deepEqual(section.map((l) => l.id), ["ed", "pr", "pr1", "pq", "xp", "xp1", "xp2", "sk"]);
  const after = adaptedVersion(BASE, [{ line: "ed", correction: { action: "move", before: null, after: "sk", scope: "section" } }]);
  assert.deepEqual(after.map((l) => l.id).at(-1), "ed");
  // Un déplacement vers une ligne retirée ne fait rien.
  const gone = adaptedVersion(BASE, [{ line: "xp1", correction: { action: "remove" } }, { line: "xp2", correction: { action: "move", before: "xp1", after: null, scope: "line" } }]);
  assert.deepEqual(gone.map((l) => l.id).slice(1, 3), ["xp", "xp2"]);
});

test("une seule Correction de texte gardée par ligne : en garder une écarte l'autre", () => {
  const objections = [obj("o1", "xp2", rewrite("Presented weekly results to 12 managers")), obj("o2", "xp2", rewrite("Presented results to 12 managers in Lyon"), { judges: ["recruiter"] }), obj("o3", "xp2", { action: "move", before: "xp1", after: null, scope: "line" })];
  let decisions = decide({}, objections, "o1", { choice: "keep" });
  decisions = decide(decisions, objections, "o3", { choice: "keep" });
  decisions = decide(decisions, objections, "o2", { choice: "keep" });
  assert.deepEqual(decisions, { o1: { choice: "dismiss", replacedBy: "o2" }, o2: { choice: "keep" }, o3: { choice: "keep" } });
});

test("les Corrections de la Demande en plus et celles de la personne entrent comme les autres", () => {
  const requestCorrections = [obj("d1", "ed", { action: "rewrite", text: "Université du Léman · Expected Graduation: Jan 2028", unsourced: [], from: { Jan: "request" } }, { severity: null, judges: ["request"] })];
  const manual = [{ id: "m1", line: "sk", correction: { action: "rewrite" as const, text: "Languages: Python, SQL, C++", unsourced: [], from: {} } }];
  const version = adaptedVersion(BASE, effectiveCorrections({ objections: [], requestCorrections, decisions: { d1: { choice: "keep" } }, manual }));
  assert.equal(version[0].text, "Université du Léman · Expected Graduation: Jan 2028");
  assert.equal(version.at(-1)?.text, "Languages: Python, SQL, C++");
});

test("la Version adaptée se range par rubriques et entrées, pour l'aperçu et le PDF", () => {
  const sections = sectionsOf(adaptedVersion(BASE, []));
  assert.deepEqual(sections.map((s) => s.title), ["Education", "Experience", "Projects", "Skills"]);
  assert.deepEqual(sections[1].blocks.map((b) => [b.head.id, b.bullets.map((x) => x.id)]), [["xp", ["xp1", "xp2"]]]);
  assert.deepEqual(sections[3].blocks.map((b) => b.head.id), ["sk"]);
});

test("les Objections se rangent pour l'écran : la Demande, puis par Gravité ; celles sans Correction à part", () => {
  const objections = [
    obj("o1", "xp2", rewrite("x"), { severity: "blocking" }),
    obj("o2", "sk", null, { severity: "important", dropped: { why: "skill", terms: ["Java"] } }),
    obj("o3", null, null, { severity: "minor" }),
    obj("o4", "pr1", { action: "remove" }, { severity: "minor" }),
  ];
  const requestCorrections = [obj("d1", "ed", { action: "remove" }, { severity: null, judges: ["request"] })];
  const items = panelItems([...objections, ...requestCorrections], new Map());
  const decide = sortItems(items.filter((i) => itemTray(i) === "decide"), "severity", BASE);
  assert.deepEqual(decide.map((i) => i.key), ["d1", "o1", "o4"]);
  assert.deepEqual(items.filter((i) => itemTray(i) === "none").map((i) => i.key), ["o2", "o3"]);
  // Ordre du CV : la position de la ligne, celle qui vise tout le CV d'abord.
  assert.deepEqual(sortItems(items, "cv", BASE).map((i) => i.key), ["o3", "d1", "o1", "o4", "o2"]);
});

test("l'empreinte change avec la Version adaptée et avec l'en-tête du PDF", () => {
  const plain = adaptedVersion(BASE, []);
  const moved = adaptedVersion(BASE, [{ line: "xp2", correction: { action: "move", before: "xp1", after: null, scope: "line" } }]);
  const header = { name: "Camille Martin", contacts: ["camille@example.org"] };
  assert.equal(digestOf(plain, header), digestOf(adaptedVersion(BASE, []), header));
  assert.notEqual(digestOf(plain, header), digestOf(moved, header));
  assert.notEqual(digestOf(plain, header), digestOf(plain, { ...header, contacts: [] }));
  assert.match(digestOf(plain, header), /^[a-z0-9]{1,64}$/);
});

test("ce que la base rend est relu prudemment : une forme inconnue est ignorée, jamais appliquée", () => {
  const parsed = parseAdaptation({
    id: "a1",
    opportunity_id: "opp",
    base: [{ id: "x", position: 0, kind: "project", section: "P", parent_id: null, text: "T" }, { id: 3 }],
    objections: [{ id: "o1", line: "x", severity: "nope", judges: ["ats"], reasons: [], correction: { action: "add", text: "Kubernetes" } }],
    request_corrections: "pas un tableau",
    decisions: { o1: { choice: "keep" }, o2: { choice: "whatever" } },
    manual: [{ id: "m1", line: "x", correction: { action: "remove" } }, { id: "m2", line: "x", correction: { action: "rewrite" } }],
    header: { name: "Camille", contacts: ["a", 4] },
    jury_status: "done",
    request_status: null,
    request_count: 0,
  });
  assert.deepEqual(parsed.base.map((b) => b.id), ["x"]);
  assert.equal(parsed.objections[0].correction, null);
  assert.equal(parsed.objections[0].severity, "minor");
  assert.deepEqual(parsed.requestCorrections, []);
  assert.deepEqual(parsed.decisions, { o1: { choice: "keep" } });
  assert.deepEqual(parsed.manual.map((m) => m.id), ["m1"]);
  assert.deepEqual(parsed.header, { name: "Camille", contacts: ["a"] });
});

test("le témoin du worker (scraper/tests/fixtures/cvjury) se relit tel quel : même forme des deux côtés", () => {
  const written = JSON.parse(readFileSync(new URL("../../../../scraper/tests/fixtures/cvjury/objections.json", import.meta.url), "utf8")) as { objections: Record<string, unknown>[] };
  const parsed = parseAdaptation({ objections: written.objections }).objections;
  assert.equal(parsed.length, written.objections.length);
  parsed.forEach((o, i) => {
    const raw = written.objections[i];
    assert.equal(o.id, raw.id);
    assert.equal(o.line, raw.line);
    assert.equal(o.severity, raw.severity);
    assert.deepEqual(o.judges, raw.judges);
    assert.equal(o.correction?.action ?? null, (raw.correction as { action?: string } | null)?.action ?? null);
    assert.deepEqual(o.dropped ?? null, raw.dropped ?? null);
  });
});

test("les coordonnées de l'en-tête : séparées par « · » ou « | »", () => {
  assert.deepEqual(contactsOf("camille@example.org · +33 6 00 00 00 00 |  github.com/camille ·"), ["camille@example.org", "+33 6 00 00 00 00", "github.com/camille"]);
  assert.deepEqual(contactsOf(""), []);
});

// --- refonte de la page (26/10) : conflits, bacs, verdicts, progression, diff -------------------

test("un retrait et un autre geste sur la même ligne ne s'ajoutent pas : garder l'un écarte l'autre déjà gardé", () => {
  const objections = [obj("o1", "xp2", rewrite("Presented weekly results to 12 managers")), obj("o2", "xp2", { action: "remove" }, { judges: ["recruiter"] }), obj("o3", "xp1", { action: "remove" })];
  let decisions = decide({}, objections, "o1", { choice: "keep" });
  decisions = decide(decisions, objections, "o3", { choice: "keep" });
  decisions = decide(decisions, objections, "o2", { choice: "keep" });
  assert.deepEqual(decisions, { o1: { choice: "dismiss", replacedBy: "o2" }, o2: { choice: "keep" }, o3: { choice: "keep" } });
  // Et dans l'autre sens : « Modifier » est un texte, il écarte le retrait gardé.
  decisions = decide(decisions, objections, "o1", { choice: "edit", text: "Presented results" });
  assert.deepEqual(decisions.o2, { choice: "dismiss", replacedBy: "o1" });
});

test("conflit : des Juges différents qui tirent en sens contraires sur une ligne ; jamais la Demande, jamais un même Juge", () => {
  const objections = [
    obj("a", "sk", rewrite("Languages: Python, SQL, Java"), { judges: ["ats"] }),
    obj("b", "sk", { action: "remove" }, { judges: ["manager"] }),
    obj("c", "xp2", rewrite("Presented results"), { judges: ["ats"] }),
    obj("d", "xp2", { action: "move", before: "xp1", after: null, scope: "line" }, { judges: ["recruiter"] }), // texte + déplacement : compatibles
    obj("e", "pr1", rewrite("Engine A"), { judges: ["ats", "recruiter"] }),
    obj("f", "pr1", rewrite("Engine B"), { judges: ["recruiter"] }), // un Juge en commun : pas un conflit entre Juges
    obj("g", "ed", rewrite("Université du Léman"), { judges: ["manager"] }),
  ];
  const request = [obj("r", "ed", { action: "remove" }, { severity: null, judges: ["request"] })];
  const conflicts = conflictsOf([...objections, ...request]);
  assert.deepEqual([...conflicts.entries()].map(([line, m]) => [line, m.map((o) => o.id)]), [["sk", ["a", "b"]]]);
  // Trancher : la Correction choisie entre, l'autre est écartée sans avoir été décidée.
  const settled = settle({}, objections, conflicts.get("sk")!, "b", { choice: "keep" });
  assert.deepEqual(settled, { b: { choice: "keep" }, a: { choice: "dismiss", replacedBy: "b" } });
  assert.equal(adaptedVersion(BASE, effectiveCorrections({ objections, requestCorrections: [], decisions: settled, manual: [] })).some((l) => l.id === "sk"), false);
});

test("les bacs : à décider, à confirmer (mot sans source), sans correction possible (écartée ou tout le CV)", () => {
  assert.equal(trayOf(obj("a", "sk", rewrite("Languages: Python, SQL"))), "decide");
  assert.equal(trayOf(obj("b", "sk", rewrite("Languages: Python, SQL, Kubernetes", ["Kubernetes"]))), "confirm");
  assert.equal(trayOf(obj("c", "sk", { action: "remove" })), "decide");
  assert.equal(trayOf(obj("d", "sk", null, { dropped: { why: "skill", terms: ["Java"] } })), "none");
  assert.equal(trayOf(obj("e", null, rewrite("x"))), "none");
});

test("verdict par Juge et progression : sans score, la plus grave et ce qui reste à décider", () => {
  const objections = [
    obj("a", "sk", rewrite("x"), { severity: "blocking", judges: ["ats"] }),
    obj("b", "xp2", { action: "remove" }, { severity: "minor", judges: ["ats", "recruiter"] }),
    obj("c", "sk", null, { severity: "important", judges: ["manager"], dropped: { why: "skill", terms: ["Java"] } }),
  ];
  const requestCorrections = [obj("r", "ed", { action: "remove" }, { severity: null, judges: ["request"] })];
  const a = { objections, requestCorrections, decisions: { b: { choice: "dismiss" as const } } };
  assert.deepEqual(verdictsOf(a), [
    { judge: "ats", said: null, worst: "blocking", total: 2, open: 1, decided: 1 },
    { judge: "recruiter", said: null, worst: "minor", total: 1, open: 0, decided: 1 },
    { judge: "manager", said: null, worst: "important", total: 1, open: 0, decided: 0 },
    { judge: "request", said: null, worst: null, total: 1, open: 1, decided: 0 },
  ]);
  assert.deepEqual(progressOf(a), { decided: 1, total: 3 });
  assert.deepEqual(verdictsOf({ objections: [], requestCorrections: [], decisions: {} }).map((v) => v.judge), ["ats", "recruiter", "manager"]);
  assert.deepEqual([...objectionsByLine([...objections, obj("z", null, null)]).entries()].map(([l, os]) => [l, os.map((o) => o.id)]), [["sk", ["a", "c"]], ["xp2", ["b"]]]);
});

test("diff mot à mot : ce qui reste, ce qui part (barré), ce qui arrive", () => {
  assert.deepEqual(wordDiff("Outils : Git, Linux, pandas", "Outils : Git, Linux, pandas, NumPy"), [
    { kind: "same", text: "Outils : Git, Linux, pandas" },
    { kind: "add", text: ", NumPy" },
  ]);
  assert.deepEqual(wordDiff("Built a C++ engine.", "Built a fast C++ engine."), [
    { kind: "same", text: "Built a " },
    { kind: "add", text: "fast " },
    { kind: "same", text: "C++ engine." },
  ]);
  assert.deepEqual(wordDiff("Presented results to 12 managers", "Presented weekly results to 12 managers"), [
    { kind: "same", text: "Presented " },
    { kind: "add", text: "weekly " },
    { kind: "same", text: "results to 12 managers" },
  ]);
  assert.deepEqual(wordDiff("", "Nouveau"), [{ kind: "add", text: "Nouveau" }]);
  // L'espace entre un mot gardé et un retrait ne disparaît pas (« secondemesurés »).
  const tail = wordDiff("par seconde mesurés sur un portable", "par seconde");
  assert.equal(tail.map((p) => p.text).join(""), "par seconde mesurés sur un portable");
  assert.equal(sameShare(wordDiff("a b c", "a b c")), 1);
  assert.ok(sameShare(wordDiff("Trésorière du club d'aviron", "Moteur d'appariement en C++")) < 0.34);
});

test("annuler une décision : celle qu'elle avait remplacée redevient à décider (pas « Remplacée » pour rien)", () => {
  const objections = [obj("o1", "xp2", rewrite("Presented weekly results")), obj("o2", "xp2", rewrite("Presented results in Lyon"), { judges: ["recruiter"] })];
  let c = choose({ decisions: {}, manual: [] }, objections, "o1", { choice: "keep" });
  c = choose(c, objections, "o2", { choice: "keep" });
  assert.deepEqual(c.decisions, { o1: { choice: "dismiss", replacedBy: "o2" }, o2: { choice: "keep" } });
  c = choose(c, objections, "o2", null);
  assert.deepEqual(c.decisions, {});
});

test("décision et correction à la main : la plus récente l'emporte et se voit dans l'aperçu", () => {
  const objections = [obj("o1", "xp2", rewrite("Presented weekly results to 12 managers"))];
  const hand = { id: "m1", line: "xp2", correction: { action: "rewrite" as const, text: "Presented results to the team", unsourced: [], from: {} } };
  // À la main d'abord, puis garder la Correction du Juge : la main s'efface, la Correction se voit.
  let c = addManual({ decisions: {}, manual: [] }, objections, hand);
  c = choose(c, objections, "o1", { choice: "keep" });
  assert.deepEqual(c.manual, []);
  const seen = (x: typeof c) => adaptedVersion(BASE, effectiveCorrections({ objections, requestCorrections: [], ...x })).find((l) => l.id === "xp2")?.text;
  assert.equal(seen(c), "Presented weekly results to 12 managers");
  // Puis à la main de nouveau : la Correction gardée est écartée (« Remplacée »), la main se voit.
  c = addManual(c, objections, { ...hand, id: "m2" });
  assert.deepEqual(c.decisions.o1, { choice: "dismiss", replacedBy: "m2" });
  assert.equal(seen(c), "Presented results to the team");
  // Une correction à la main qui ne contredit pas (un déplacement) ne touche à rien.
  c = choose(c, objections, "o1", { choice: "keep" });
  c = addManual(c, objections, { id: "m3", line: "xp2", correction: { action: "move", before: "xp1", after: null, scope: "line" } });
  assert.deepEqual(c.decisions.o1, { choice: "keep" });
  // Trancher un conflit retire aussi la correction à la main contraire.
  const rivals = [obj("a", "sk", rewrite("Languages: Python")), obj("b", "sk", { action: "remove" }, { judges: ["manager"] })];
  const handSk = { id: "m4", line: "sk", correction: { action: "rewrite" as const, text: "Languages: SQL", unsourced: [], from: {} } };
  const settled = chooseInConflict({ decisions: {}, manual: [handSk] }, rivals, rivals, "b", { choice: "keep" });
  assert.deepEqual(settled.manual, []);
});

test("remettre une puce dont l'entrée est retirée remet l'entrée ; un retrait écarté reste écarté", () => {
  const objections = [obj("o1", "xp", { action: "remove" }), obj("o2", "pr", { action: "remove" })];
  let c = choose({ decisions: {}, manual: [] }, objections, "o1", { choice: "keep" });
  c = choose(c, objections, "o2", { choice: "dismiss" });
  assert.equal(adaptedVersion(BASE, effectiveCorrections({ objections, requestCorrections: [], ...c })).some((l) => l.id === "xp1"), false);
  const back = restoreLine(c, objections, BASE, "xp1");
  const version = adaptedVersion(BASE, effectiveCorrections({ objections, requestCorrections: [], ...back }));
  assert.ok(version.some((l) => l.id === "xp") && version.some((l) => l.id === "xp1"));
  assert.deepEqual(back.decisions, { o2: { choice: "dismiss" } });
  // Retirée à la main avec son entrée : pareil.
  const byHand = restoreLine({ decisions: {}, manual: [{ id: "m1", line: "pr", correction: { action: "remove" } }] }, [], BASE, "pr1");
  assert.deepEqual(byHand.manual, []);
  // Remettre une puce dont l'entrée n'a qu'un retrait ÉCARTÉ ne change pas cette décision.
  const kept = restoreLine({ decisions: { o2: { choice: "dismiss" } }, manual: [] }, objections, BASE, "pr1");
  assert.deepEqual(kept.decisions, { o2: { choice: "dismiss" } });
});

test("décidée = une seule règle : un « garder » sans « Je confirme » sur un mot sans source n'est pas décidé", () => {
  const unsure = obj("o1", "pr1", rewrite("Matching engine, Kubernetes", ["Kubernetes"]));
  assert.equal(isDecided(unsure, { choice: "keep" }), false);
  assert.equal(isDecided(unsure, { choice: "keep", confirmed: true }), true);
  assert.equal(isDecided(unsure, { choice: "dismiss" }), true);
  const a = { objections: [unsure], requestCorrections: [], decisions: { o1: { choice: "keep" as const } } };
  assert.deepEqual(progressOf(a), { decided: 0, total: 1 });
  assert.equal(verdictsOf(a)[0].open, 1);
  assert.equal(lineMarks(a.objections, a.decisions, new Map()).get("pr1")?.open, 1);
});
