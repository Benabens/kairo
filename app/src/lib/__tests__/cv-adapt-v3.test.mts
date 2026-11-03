import { test } from "node:test";
import assert from "node:assert/strict";
import { basePlan, battleOf, changedLines, parseAdaptation, revertMessage, targetsSummary, verdictsOf, type BaseLine } from "../cv/adapt.ts";

// Le jury refait le 02/11 (complément de Ben) : verdict rédigé par chaque Juge, ordre de bataille,
// Crible sans offre, et la Version du Crible appliquée au CV de base.
const BASE: BaseLine[] = [
  { id: "xp", position: 0, kind: "experience", section: "Experience", parentId: null, text: "NanoSynex — Software Engineering Intern" },
  { id: "b1", position: 1, kind: "bullet", section: "Experience", parentId: "xp", text: "Built the acquisition pipeline in Python" },
  { id: "pr", position: 2, kind: "project", section: "Projects", parentId: null, text: "Sneaker Resale Venture" },
  { id: "p1", position: 3, kind: "bullet", section: "Projects", parentId: "pr", text: "Bot that bought 300 pairs" },
  { id: "sk", position: 4, kind: "skills", section: "Skills", parentId: null, text: "Languages: Python, C/C++" },
];

const row = (over: Record<string, unknown> = {}) =>
  parseAdaptation({
    id: "c1",
    opportunity_id: null,
    scope: "base",
    base: BASE.map((b) => ({ ...b, parent_id: b.parentId })),
    jury_status: "done",
    objections: [
      { id: "o1", line: "pr", severity: "blocking", judges: ["recruiter"], reasons: [{ judge: "recruiter", reason: "Pour une banque, ça se lit comme du scalping par bot." }], correction: { action: "remove" } },
      { id: "o2", line: "b1", severity: "important", judges: ["manager"], reasons: [{ judge: "manager", reason: "Ça décrit une fonctionnalité, pas l'ingénierie." }], correction: { action: "clarify", text: "Built the Python data-acquisition pipeline", unsourced: [], from: {} } },
      { id: "o3", line: "sk", severity: "important", judges: ["manager"], reasons: [{ judge: "manager", reason: "C/C++ sans projet C++." }], correction: null, dropped: { why: "skill", terms: [] } },
    ],
    verdicts: { ats: "Passe, mais de justesse sur les mots-clés.", recruiter: "Rejet possible, pour une seule ligne." },
    battle: [
      { id: "o1", scope: "here", why: "Une ligne qui coûte la candidature." },
      { id: "o9", scope: "here", why: "N'existe plus." },
      { id: "o2", scope: "everywhere", why: "Vaut pour toutes tes candidatures." },
    ],
    targets: { headline: "Stage SWE ou quant", keywords: ["C++"], companies: [{ company: "Jane Street", tier: 1 }, { company: "Optiver", tier: 2 }] },
    applied_at: null,
    ...over,
  });

test("le Crible se relit : périmètre, Cibles, verdicts et ordre de bataille", () => {
  const a = row();
  assert.equal(a.scope, "base");
  assert.equal(a.opportunityId, "");
  assert.equal(a.targets.headline, "Stage SWE ou quant");
  assert.equal(a.verdicts.ats, "Passe, mais de justesse sur les mots-clés.");
  assert.equal(a.appliedAt, null);
  // Une Adaptation d'avant la 198 n'a ni périmètre ni verdict : c'est une offre.
  const old = parseAdaptation({ id: "a1", opportunity_id: "op", base: [], objections: [] });
  assert.equal(old.scope, "offer");
  assert.deepEqual(old.verdicts, {});
  assert.deepEqual(old.battle, []);
});

test("le verdict d'un Juge est sa phrase quand il l'a dite, sinon celui de la Gravité", () => {
  const verdicts = verdictsOf(row());
  assert.equal(verdicts.find((v) => v.judge === "ats")?.said, "Passe, mais de justesse sur les mots-clés.");
  assert.equal(verdicts.find((v) => v.judge === "manager")?.said, null);
  assert.equal(verdicts.find((v) => v.judge === "manager")?.worst, "important");
});

test("l'ordre de bataille ne cite que des objections du jury, et dit ce qui est décidé", () => {
  const a = row({ decisions: { o1: { choice: "keep" } } });
  const steps = battleOf(a);
  assert.deepEqual(steps.map((s) => [s.objection.id, s.scope, s.decided]), [["o1", "here", true], ["o2", "everywhere", false]]);
});

test("les Cibles se disent en une ligne", () => {
  assert.equal(targetsSummary(row().targets), "Stage SWE ou quant · C++ · Jane Street, Optiver");
  assert.equal(targetsSummary({ headline: "", keywords: [], companies: [] }), "");
});

test("appliquer le Crible envoie toutes les lignes : la nouvelle version, et ce qui sort du CV", () => {
  const a = row({ decisions: { o1: { choice: "keep" }, o2: { choice: "keep" } } });
  assert.deepEqual(basePlan(a), [
    { id: "xp", position: 0, text: "NanoSynex — Software Engineering Intern", removed: false },
    { id: "b1", position: 1, text: "Built the Python data-acquisition pipeline", removed: false },
    // Les places d'origine sont reprises dans l'ordre de la version : une ligne qui ne bouge pas garde la sienne.
    { id: "sk", position: 4, text: "Languages: Python, C/C++", removed: false },
    // Retirée avec son entrée : elles sortent du CV de base, jamais supprimées (« hors du CV actuel »), à leur place.
    { id: "pr", position: 2, text: "Sneaker Resale Venture", removed: true },
    { id: "p1", position: 3, text: "Bot that bought 300 pairs", removed: true },
  ]);
  // Deux lignes changent vraiment (un texte, une rubrique retirée avec sa puce) : trois lignes.
  assert.deepEqual(changedLines(a).map((l) => l.id), ["b1", "pr", "p1"]);
});

test("une rubrique déplacée reprend les places d'origine dans le nouvel ordre", () => {
  const a = row({
    objections: [{ id: "o1", line: "pr", severity: "important", judges: ["recruiter"], reasons: [{ judge: "recruiter", reason: "Le projet d'abord." }], correction: { action: "move", before: "xp", after: null, scope: "section" } }],
    decisions: { o1: { choice: "keep" } },
  });
  assert.deepEqual(basePlan(a).map((l) => [l.id, l.position, l.removed]), [["pr", 0, false], ["p1", 1, false], ["xp", 2, false], ["b1", 3, false], ["sk", 4, false]]);
  assert.deepEqual(changedLines(a).map((l) => l.id), ["pr", "p1", "xp", "b1"]);
});

test("chaque Juge garde sa gravité quand deux objections se fondent", () => {
  const a = row({
    objections: [{ id: "o1", line: "pr", severity: "blocking", judges: ["ats", "recruiter"], reasons: [{ judge: "ats", reason: "Hors sujet.", severity: "minor" }, { judge: "recruiter", reason: "Scalping par bot.", severity: "blocking" }], correction: { action: "remove" } }],
  });
  assert.deepEqual(a.objections[0].reasons.map((r) => [r.judge, r.severity]), [["ats", "minor"], ["recruiter", "blocking"]]);
  const verdicts = verdictsOf(a);
  assert.equal(verdicts.find((v) => v.judge === "ats")?.worst, "minor");
  assert.equal(verdicts.find((v) => v.judge === "recruiter")?.worst, "blocking");
  // Un témoin d'avant (raisons sans gravité) prend celle de l'objection.
  assert.equal(verdictsOf(row()).find((v) => v.judge === "recruiter")?.worst, "blocking");
});

test("revenir à l'avant se dit en clair", () => {
  assert.equal(revertMessage(3, 0), "Ton CV est revenu à l'avant : 3 lignes reprises.");
  assert.equal(revertMessage(1, 2), "Ton CV est revenu à l'avant : 1 ligne reprise ; 2 que tu as changées depuis sont gardées.");
  assert.equal(revertMessage(0, 1), "Rien à reprendre : la ligne que tu as changée depuis est gardée.");
  assert.equal(revertMessage(0, 0), "Ton CV est revenu à l'avant.");
});

test("rien de décidé : appliquer ne change rien", () => {
  const plan = basePlan(row());
  assert.ok(plan.every((l) => !l.removed && BASE.find((b) => b.id === l.id)?.text === l.text));
});
