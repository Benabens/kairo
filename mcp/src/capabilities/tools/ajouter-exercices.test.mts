import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { KairoError } from "../../core/errors.js";
import { InputRequiredSignal } from "../../core/interaction.js";
import { CAP, CAP_SENTINELS } from "../../testing/capacites-db.js";
import { IV, saisieCtx, saisieDb } from "../../testing/saisie-db.js";
import { NO, YES } from "../../testing/write-db.js";
import ajouter from "./ajouter-exercices.js";

type Args = Parameters<typeof ajouter.run>[1];
const run = (w: ReturnType<typeof saisieDb>, args: Args, answers: Record<string, unknown> = {}) => ajouter.run(saisieCtx(w, answers), args);
const of = (w: ReturnType<typeof saisieDb>, interview: string) =>
  w.db.interview_exercise.filter((e) => e.interview_id === interview).sort((a, b) => Number(a.position) - Number(b.position));

const SUSQ: Args["exercices"] = [
  {
    titre: "Question 1 — Bank requests",
    enonce: "Given an array of bank requests, return the balances.",
    exemples: ["Input: [1,2]\nOutput: [3]", "Input: []\nOutput: []"],
    regles: ["1 ≤ n ≤ 10^5", "Limite de temps : 4 s"],
    signature: "def solution(balances, requests):",
  },
  { titre: "Question 2 — Matrix spiral", enonce: "Return the matrix in spiral order." },
];

describe("outil ajouter_exercices", () => {
  it("demande la confirmation, puis ajoute à la suite, énoncé + exemples recopiés, rien d'inventé", async () => {
    const w = saisieDb();
    await assert.rejects(run(w, { entretien_id: IV.past, exercices: SUSQ }), (e) => e instanceof InputRequiredSignal);
    assert.equal(of(w, IV.past).length, 0);
    const out = await run(w, { entretien_id: IV.past, exercices: SUSQ }, { confirmer: YES });
    assert.equal(out.statut, "ajoute");
    const rows = of(w, IV.past);
    assert.deepEqual(
      rows.map((r) => [r.position, r.title]),
      [
        [0, "Question 1 — Bank requests"],
        [1, "Question 2 — Matrix spiral"],
      ],
    );
    const first = rows[0] as Record<string, unknown>;
    assert.equal(
      first.statement,
      "Given an array of bank requests, return the balances.\n\nExemple 1 :\nInput: [1,2]\nOutput: [3]\n\nExemple 2 :\nInput: []\nOutput: []",
    );
    assert.deepEqual(first.rules, ["1 ≤ n ≤ 10^5", "Limite de temps : 4 s"]);
    assert.equal(first.signature, "def solution(balances, requests):");
    for (const k of ["difficulty", "format", "summary", "starter_code", "time_limit_minutes"])
      assert.equal(first[k], null, `${k} absent → null`);
    assert.deepEqual(first.pitfalls, []);
    assert.equal(out.ajoutes.length, 2);
    assert.equal(out.ajoutes[0]?.id, first.id);
    assert.match(ajouter.render(out), /exercice [0-9a-f-]{36}/);
  });

  it("à la suite des exercices existants ; un titre déjà là n'est pas ajouté deux fois ; tous là → rien demandé", async () => {
    const w = saisieDb();
    // Fixture Nova : « Carnet d'ordres » (0) et « Moyenne mobile » (1).
    const args: Args = { entretien_id: CAP.interviewNova, exercices: [{ titre: "carnet d'ordres" }, { titre: "Fenêtre glissante" }] };
    const out = await run(w, args, { confirmer: YES });
    assert.deepEqual(out.deja_la, ["carnet d'ordres"]);
    assert.equal(out.ajoutes.length, 1);
    assert.equal(out.ajoutes[0]?.numero, 3);
    assert.equal(of(w, CAP.interviewNova).at(-1)?.position, 2);
    const again = await run(w, args);
    assert.equal(again.statut, "deja_la");
    assert.equal(of(w, CAP.interviewNova).length, 3);
  });

  it("deux exercices au même titre dans la demande : refusé, rien d'écrit", async () => {
    const w = saisieDb();
    await assert.rejects(
      run(w, { entretien_id: IV.past, exercices: [{ titre: "Q1" }, { titre: "q1" }] }, { confirmer: YES }),
      (e) => e instanceof KairoError && e.code === "entree_invalide",
    );
    assert.equal(of(w, IV.past).length, 0);
  });

  it("refus de la confirmation : rien d'écrit ; entretien inconnu : introuvable ; paywall : refusé avant la question", async () => {
    const w = saisieDb();
    assert.equal((await run(w, { entretien_id: IV.past, exercices: SUSQ }, { confirmer: NO })).statut, "refusee");
    assert.equal(of(w, IV.past).length, 0);
    await assert.rejects(
      run(w, { entretien_id: "00000000-0000-4000-8000-000000000000", exercices: SUSQ }),
      (e) => e instanceof KairoError && e.code === "introuvable",
    );
    const p = saisieDb({ access: false });
    await assert.rejects(
      run(p, { entretien_id: IV.past, exercices: SUSQ }, { confirmer: YES }),
      (e) => e instanceof KairoError && e.code === "abonnement_requis",
    );
    assert.equal(of(p, IV.past).length, 0);
  });

  it("aucun contenu de l'entretien existant ne sort (code fourni, tests de la personne)", async () => {
    const w = saisieDb();
    const out = await run(w, { entretien_id: CAP.interviewNova, exercices: [{ titre: "Nouveau" }] }, { confirmer: YES });
    assert.ok(!JSON.stringify(out).includes(CAP_SENTINELS.answerCode));
    assert.ok(!JSON.stringify(out).includes(CAP_SENTINELS.interviewNotes));
  });

  it("annotations : ajout seulement, rejouable", () => {
    assert.deepEqual(ajouter.annotations, { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false });
  });
});
