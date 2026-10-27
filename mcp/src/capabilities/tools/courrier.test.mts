import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fixedClock } from "../../core/clock.js";
import { bareClient, CAP, capDb, leakedCap, TODAY } from "../../testing/capacites-db.js";
import { testCtx } from "../../testing/context.js";
import sansSuite from "./candidatures-sans-suite.js";
import tool from "./courrier.js";

const ctx = (db: SupabaseClient = capDb().client) => testCtx({ db, clock: fixedClock(TODAY) });

describe("outil courrier", () => {
  it("7 derniers jours : le plus récent d'abord, lecture et décision en français, candidature rattachée", async () => {
    const out = await tool.run(ctx(), {});
    assert.equal(out.depuis, "2026-01-03");
    assert.deepEqual(
      out.messages.map((m) => m.recu_le),
      ["2026-01-09", "2026-01-08", "2026-01-07"],
    );
    const refus = out.messages.find((m) => m.lecture === "refus");
    assert.equal(refus?.decision, "appliqué");
    assert.equal(refus?.par, "Kairo");
    assert.deepEqual(refus?.candidature, { id: CAP.appRefused, titre: "Quant Trader Intern 2026", entreprise: "Nova Trading" });
    assert.deepEqual(out.gmail, { connecte: true, connecte_le: "2025-12-26", a_reconnecter: false });
  });

  it("à vérifier (et pourquoi), candidatures trouvées, fenêtre plus large", async () => {
    const pending = await tool.run(ctx(), { decision: "a_verifier" });
    assert.equal(pending.messages.length, 1);
    assert.equal(pending.messages[0].a_verifier_parce_que, "domaine de l'employeur non prouvé");
    assert.equal(pending.messages[0].rendez_vous_le, "2026-01-14");
    const found = await tool.run(ctx(), { decision: "decouvertes" });
    assert.deepEqual(found.messages[0].decouverte, { entreprise: "Orbit Labs", intitule: "Research Intern", carte_creee: false });
    assert.equal((await tool.run(ctx(), { jours: 60 })).messages.length, 4);
  });

  it("jamais l'adresse Gmail, le corps, la clé du message, l'instantané d'annulation ni une adresse citée", async () => {
    const out = await tool.run(ctx(), { jours: 60 });
    assert.deepEqual(leakedCap(out), []);
    const text = tool.render(await tool.run(ctx(), {}));
    assert.deepEqual(leakedCap(text), []);
    assert.match(text, /adresse e-mail retirée/);
    assert.doesNotMatch(JSON.stringify(out), /mail\.google\.com|ben\.gmail/);
  });

  it("Courrier pas encore ouvert : dit en clair", async () => {
    const out = await tool.run(ctx(bareClient()), {});
    assert.equal(out.disponible, false);
    assert.equal(out.gmail, null);
  });
});

describe("outil candidatures_sans_suite", () => {
  it("règle de relance de l'app (10 jours) : la dernière étape datée compte, la plus ancienne d'abord", async () => {
    const out = await sansSuite.run(ctx(), {});
    assert.equal(out.seuil_jours, 10);
    const ids = out.candidatures.map((c) => c.candidature_id);
    assert.ok(ids.includes(CAP.appSentOld), "envoyée il y a 20 jours, sans nouvelles");
    assert.ok(!ids.includes(CAP.appSentRecentEvent), "réponse il y a 3 jours : pas sans suite");
    assert.ok(!ids.includes(CAP.appRefused), "refusée : terminée");
    assert.ok(!ids.includes(CAP.appTracked), "pas encore envoyée");
    const old = out.candidatures.find((c) => c.candidature_id === CAP.appSentOld);
    assert.equal(old?.jours_sans_nouvelles, 20);
    assert.equal(old?.relancer_depuis_le, "2025-12-31");
    assert.match(sansSuite.render(out), /Orion Bank — SWE Intern — Candidaté, envoyée le 2025-12-21 — 20 jours sans nouvelles/);
  });

  it("seuil réglable", async () => {
    const out = await sansSuite.run(ctx(), { jours: 25 });
    assert.equal(out.candidatures.length, 0);
    const lower = await sansSuite.run(ctx(), { jours: 3 });
    assert.ok(lower.candidatures.some((c) => c.candidature_id === CAP.appSentRecentEvent));
  });
});
