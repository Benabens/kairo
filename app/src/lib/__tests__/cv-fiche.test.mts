import { test } from "node:test";
import assert from "node:assert/strict";
import { EMPTY_SHEET, parseSheet, type CvLine } from "../cv/sheet.ts";
import {
  addPersonItem,
  editShown,
  ficheView,
  openerFor,
  parseChatFiche,
  removeShown,
  sourcesOfThread,
  type ChatMessage,
  type FicheItem,
} from "../cv/fiche.ts";

// Une ligne fictive : une expérience, la puce travaillée, une puce sœur.
const entry: CvLine = { id: "xp", kind: "experience", section: "Experience", parentId: null, text: "NanoSynex — Software Engineering Intern · 2025", sheet: EMPTY_SHEET };
const bullet: CvLine = { id: "b1", kind: "bullet", section: "Experience", parentId: "xp", text: "Built the acquisition pipeline in Python — github.com/camille/nanosynex", sheet: EMPTY_SHEET };
const sister: CvLine = { id: "b2", kind: "bullet", section: "Experience", parentId: "xp", text: "Reduced processing time by 40%", sheet: EMPTY_SHEET };
const LINES = [entry, bullet, sister];

const msg = (id: string, author: ChatMessage["author"], body: string, extra: Partial<ChatMessage> = {}): ChatMessage => ({ id, author, via: null, kind: null, title: null, body, createdAt: "2026-11-02T09:00:00Z", ...extra });
const THREAD: ChatMessage[] = [
  msg("m1", "kairo", "Qu'as-tu construit, toi, et avec quoi ?"),
  msg("m2", "person", "J'ai écrit seul le pipeline qui lit les CSV des capteurs, en FastAPI et Postgres."),
  msg("m3", "claude", "Résumé du dépôt : 14 modules Python, tests pytest.", { kind: "repo", title: "Dépôt nanosynex", via: "mcp" }),
];
const item = (part: FicheItem["part"], text: string, refs: [string, string][], extra: Partial<FicheItem> = {}): FicheItem => ({
  key: `${part}:${text.length}`,
  part,
  text,
  sources: refs.map(([ref, quote]) => ({ ref, quote })),
  ...extra,
});

const view = (line: CvLine, fiche: FicheItem[], messages = THREAD) => ficheView({ line, lines: LINES.map((l) => (l.id === line.id ? line : l)), fiche, messages });

test("ce que Kairo a rangé s'affiche avec sa source, sans rien à garder", () => {
  const v = view(bullet, [item("did", "J'ai écrit seul le pipeline de lecture des CSV.", [["msg:m2", "J'ai écrit seul le pipeline"]])]);
  const did = v.parts.did[0];
  assert.equal(did.by, "kairo");
  assert.equal(did.toConfirm, false);
  assert.deepEqual(did.sources.map((s) => s.label), ["Toi, dans la discussion"]);
});

test("un message retiré rend « à confirmer » ce qui ne tenait qu'à lui", () => {
  const fiche = [item("did", "J'ai écrit seul le pipeline de lecture des CSV.", [["msg:m2", "J'ai écrit seul le pipeline"]])];
  const v = view(bullet, fiche, THREAD.filter((m) => m.id !== "m2"));
  assert.equal(v.parts.did[0].toConfirm, true);
  assert.equal(v.toConfirm, 1);
});

test("une question de Kairo n'est jamais une source", () => {
  const v = view(bullet, [item("did", "J'ai construit le pipeline.", [["msg:m1", "Qu'as-tu construit, toi"]])]);
  assert.equal(v.parts.did[0].toConfirm, true);
});

test("un nombre qu'aucune source ne donne est à confirmer, et nommé", () => {
  const v = view(bullet, [item("results", "Pipeline 3 fois plus rapide, temps réduit de 40 %.", [["msg:m2", "J'ai écrit seul le pipeline"]])]);
  assert.equal(v.parts.results[0].toConfirm, true);
  assert.deepEqual(v.parts.results[0].missing, ["3"]);
});

test("un Matériau envoyé depuis Claude est une source, dite comme telle", () => {
  const v = view(bullet, [item("stack", "pytest", [["msg:m3", "tests pytest"]])]);
  assert.equal(v.parts.stack[0].toConfirm, false);
  assert.equal(v.parts.stack[0].sources[0].label, "Ajouté depuis Claude : Dépôt nanosynex");
});

test("l'ancienne fiche n'est jamais perdue : relue dans les rubriques", () => {
  const legacy = parseSheet({
    notes: "Les capteurs envoyaient des CSV toutes les minutes.",
    story: { situation: "Les capteurs envoyaient des CSV.", goal: "Centraliser les mesures.", action: "J'ai écrit le pipeline.", result: "Les analystes ont leurs données le matin." },
    figures: [{ id: "f1", value: "40%", what: "temps de traitement en moins", defend: "Mesuré sur une semaine." }],
    links: [{ id: "l1", url: "https://example.org/demo", label: "Démo", kind: "demo" }],
    questions: [{ id: "q1", kind: "technical", question: "Pourquoi Postgres ?", answer: "Pour les requêtes temporelles." }],
    pitfalls: [{ id: "p1", avoid: "J'ai dirigé", say: "J'ai écrit seul", why: "Tu étais seul." }],
    dontClaim: [{ id: "d1", text: "Temps réel", why: "Toutes les minutes." }],
  });
  const v = view({ ...bullet, sheet: legacy }, []);
  assert.deepEqual(v.parts.context.map((s) => s.text), ["Les capteurs envoyaient des CSV.", "Centraliser les mesures."]);
  assert.deepEqual(v.parts.did.map((s) => s.text), ["J'ai écrit le pipeline."]);
  assert.deepEqual(v.parts.results.map((s) => s.text), ["Les analystes ont leurs données le matin.", "40% — temps de traitement en moins (Mesuré sur une semaine.)"]);
  assert.deepEqual(v.parts.questions.map((s) => [s.text, s.answer]), [["Pourquoi Postgres ?", "Pour les requêtes temporelles."]]);
  assert.deepEqual(v.parts.pitfalls.map((s) => s.text), ["J'ai dirigé", "Ne pas affirmer : Temps réel"]);
  assert.ok(v.parts.links.some((s) => s.url === "https://example.org/demo"));
  // Tout est sa parole (le lien écrit dans la ligne du CV mis à part).
  assert.ok(Object.values(v.parts).flat().every((s) => s.by === "you" || s.by === "cv"));
  // Les notes restent une Source de la Discussion.
  assert.equal(sourcesOfThread({ ...bullet, sheet: legacy })[0].label, "Tes notes (ancienne fiche)");
});

test("un lien écrit dans le CV est proposé dans les liens", () => {
  const v = view(bullet, []);
  assert.deepEqual(v.parts.links.map((s) => [s.by, s.url]), [["cv", "https://github.com/camille/nanosynex"]]);
});

test("modifier un élément rangé par Kairo en fait le sien, et Kairo ne le remet plus", () => {
  const fiche = [item("did", "J'ai écrit seul le pipeline de lecture des CSV.", [["msg:m2", "J'ai écrit seul le pipeline"]])];
  const shown = view(bullet, fiche).parts.did[0];
  const sheet = editShown(EMPTY_SHEET, shown, { text: "J'ai écrit seul le pipeline d'acquisition, de bout en bout." }, () => "n1");
  const after = view({ ...bullet, sheet }, fiche).parts.did;
  assert.deepEqual(after.map((s) => [s.by, s.text]), [["you", "J'ai écrit seul le pipeline d'acquisition, de bout en bout."]]);
});

test("retirer un élément de Kairo le cache pour de bon ; retirer le sien l'efface", () => {
  const fiche = [item("stack", "FastAPI", [["msg:m2", "en FastAPI et Postgres"]])];
  let sheet = removeShown(EMPTY_SHEET, view(bullet, fiche).parts.stack[0]);
  assert.equal(view({ ...bullet, sheet }, fiche).parts.stack.length, 0);
  sheet = addPersonItem(sheet, { part: "stack", text: "Postgres" }, () => "n2");
  const mine = view({ ...bullet, sheet }, fiche).parts.stack[0];
  assert.equal(mine.text, "Postgres");
  sheet = removeShown(sheet, mine);
  assert.equal(view({ ...bullet, sheet }, fiche).parts.stack.length, 0);
});

test("un doublon de ce que la personne a écrit n'apparaît pas deux fois", () => {
  const sheet = addPersonItem(EMPTY_SHEET, { part: "stack", text: "FastAPI" }, () => "n3");
  const v = view({ ...bullet, sheet }, [item("stack", "fastapi", [["msg:m2", "en FastAPI et Postgres"]])]);
  assert.equal(v.parts.stack.length, 1);
  assert.equal(v.parts.stack[0].by, "you");
});

test("la fiche rangée se relit bornée et n'admet que des rubriques connues", () => {
  const parsed = parseChatFiche({ v: 1, items: [{ key: "did:1", part: "did", text: "ok", sources: [] }, { key: "x", part: "autre", text: "non" }, "rien"] });
  assert.deepEqual(parsed.map((i) => i.part), ["did"]);
  assert.deepEqual(parseChatFiche(null), []);
});

test("la première question se pose sans appeler l'IA, selon le type de ligne", () => {
  assert.match(openerFor("bullet"), /toi/);
  assert.match(openerFor("project"), /construit/);
  assert.notEqual(openerFor("skills"), openerFor("experience"));
});
