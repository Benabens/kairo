import { test } from "node:test";
import assert from "node:assert/strict";
import { planSplit, type SavedLine } from "../cv/plan.ts";
import type { DraftLine } from "../cv/split.ts";

let n = 0;
const newId = () => `00000000-0000-4000-8000-${String((n += 1)).padStart(12, "0")}`;
const draft = (key: string, kind: DraftLine["kind"], text: string, parentKey: string | null = null, section: string | null = "Expérience"): DraftLine => ({ key, kind, section, text, parentKey });
const saved = (id: string, text: string, over: Partial<SavedLine> = {}): SavedLine => ({ id, text, retiredAt: null, hasContent: false, ...over });

test("un premier découpage : tout est nouveau, l'en-tête n'est pas enregistré, les puces suivent leur entrée", () => {
  n = 0;
  const plan = planSplit([], [draft("h", "header", "Camille Martin", null, null), draft("e", "experience", "Atelier Rhône"), draft("b", "bullet", "Rapport automatisé", "e")], newId);
  assert.deepEqual(plan.lines, [
    { id: "00000000-0000-4000-8000-000000000001", new: true, position: 0, kind: "experience", section: "Expérience", text: "Atelier Rhône", parent_id: "" },
    { id: "00000000-0000-4000-8000-000000000002", new: true, position: 1, kind: "bullet", section: "Expérience", text: "Rapport automatisé", parent_id: "00000000-0000-4000-8000-000000000001" },
  ]);
  assert.deepEqual([plan.retire, plan.remove], [[], []]);
});

test("une ligne retrouvée (même texte, aux espaces et à la casse près) garde son identifiant, donc sa fiche", () => {
  n = 0;
  const plan = planSplit([saved("a", "Atelier  Rhône", { hasContent: true })], [draft("e", "experience", "atelier rhône")], newId);
  assert.deepEqual(plan.lines.map((l) => [l.id, l.new, l.text]), [["a", false, "atelier rhône"]]);
});

test("une ligne qui disparaît du CV : retirée si elle a une fiche, supprimée sinon ; une ligne retirée qui revient reprend sa place", () => {
  n = 0;
  const plan = planSplit(
    [saved("a", "Avec fiche", { hasContent: true }), saved("b", "Sans fiche"), saved("c", "Revenue", { retiredAt: "2026-10-01T00:00:00Z", hasContent: true }), saved("d", "Déjà retirée", { retiredAt: "2026-10-01T00:00:00Z", hasContent: true })],
    [draft("x", "project", "Revenue")],
    newId,
  );
  assert.deepEqual(plan.lines.map((l) => [l.id, l.new]), [["c", false]]);
  assert.deepEqual(plan.retire, ["a"]);
  assert.deepEqual(plan.remove, ["b"]);
});

test("deux lignes de même texte se répartissent sur deux lignes enregistrées", () => {
  n = 0;
  const plan = planSplit([saved("a", "Python"), saved("b", "Python")], [draft("1", "skills", "Python"), draft("2", "skills", "Python")], newId);
  assert.deepEqual(plan.lines.map((l) => l.id), ["a", "b"]);
});

test("plus de 300 lignes : refusé avant d'écrire", () => {
  const many = Array.from({ length: 301 }, (_, i) => draft(String(i), "bullet", `puce ${i}`));
  assert.throws(() => planSplit([], many, newId), /300/);
});
