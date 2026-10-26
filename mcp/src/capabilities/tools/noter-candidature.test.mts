import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fixedClock } from "../../core/clock.js";
import { KairoError } from "../../core/errors.js";
import { InputRequiredSignal } from "../../core/interaction.js";
import { testCtx } from "../../testing/context.js";
import { APP_IDS } from "../../testing/fixtures.js";
import { NO, writeDb, YES } from "../../testing/write-db.js";
import tool from "./noter-candidature.js";

const TODAY = "2026-01-10";
const call = (w: ReturnType<typeof writeDb>, note: string, answers: Record<string, unknown> = {}, day = TODAY) =>
  tool.run(testCtx({ db: w.client, answers, clock: fixedClock(day) }), { candidature_id: APP_IDS.interview, note });

describe("outil noter_candidature", () => {
  it("la question montre la note ; rien n'est écrit avant le oui", async () => {
    const w = writeDb(TODAY);
    await assert.rejects(
      call(w, "Rappeler Léa jeudi"),
      (e) => e instanceof InputRequiredSignal && e.request.params.message.includes("Rappeler Léa jeudi"),
    );
    assert.equal(w.db.activity.length, 0);
  });

  it("après le oui : une ligne `note` ajoutée, la colonne `notes` jamais réécrite", async () => {
    const w = writeDb(TODAY);
    const out = await call(w, "Rappeler Léa jeudi", { confirmer: YES });
    assert.equal(out.statut, "ajoutee");
    assert.deepEqual(
      w.db.activity.map((a) => [a.type, a.content, a.application_id]),
      [["note", "Rappeler Léa jeudi", APP_IDS.interview]],
    );
    assert.equal(w.db.application.find((a) => a.id === APP_IDS.interview)?.notes, "Entretien avec la lead backend.");
  });

  it("rejeu (même note, même jour) : écrite une seule fois ; un autre jour : nouvelle ligne", async () => {
    const w = writeDb(TODAY);
    await call(w, "Rappeler Léa jeudi", { confirmer: YES });
    const again = await call(w, "Rappeler Léa jeudi", { confirmer: YES });
    assert.equal(again.statut, "deja_ajoutee");
    assert.equal(w.db.activity.length, 1);
    await call(w, "Rappeler Léa jeudi", { confirmer: YES }, "2026-01-11");
    assert.equal(w.db.activity.length, 2);
  });

  it("refus : aucune note", async () => {
    const w = writeDb(TODAY);
    assert.equal((await call(w, "x", { confirmer: NO })).statut, "refusee");
    assert.equal(w.db.activity.length, 0);
  });

  it("paywall et candidature inconnue : erreurs typées", async () => {
    const p = writeDb(TODAY, { access: false });
    await assert.rejects(call(p, "x", { confirmer: YES }), (e) => e instanceof KairoError && e.code === "abonnement_requis");
    assert.equal(p.db.activity.length, 0);
    const w = writeDb(TODAY);
    await assert.rejects(
      tool.run(testCtx({ db: w.client }), { candidature_id: "00000000-0000-4000-8000-000000000000", note: "x" }),
      (e) => e instanceof KairoError && e.code === "introuvable",
    );
  });

  it("note vide refusée par le schéma ; annotations : ajoute sans écraser, pas idempotent au sens strict", () => {
    assert.equal(tool.input.safeParse({ candidature_id: APP_IDS.interview, note: "   " }).success, false);
    assert.deepEqual(tool.annotations, { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false });
  });
});
