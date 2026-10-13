/**
 * Le plafond de candidatures d'un employeur — UNE règle, lue par la file « À envoyer »
 * (`send-queue.ts`) et tenue par le serveur du copilote (`copilot-server.ts`). Relecture du
 * 13/10 : les deux comptaient chacun à leur façon, et pouvaient se contredire.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

const { employerCaps, employerKey, isSentStep, SENT_STEPS } = await import("../employer-limit");

const QUOTE = "you may submit a maximum of 2 applications";

describe("plafond de candidatures d'un employeur", () => {
  it("une candidature « partie » : envoyée, ou toute étape d'après — refusée ou sans réponse, elle a compté", () => {
    assert.deepEqual([...SENT_STEPS].sort(), ["final_round", "followed_up", "ghosted", "oa", "offer", "phone_screen", "rejected", "replied", "sent", "tech_interview"]);
    assert.deepEqual(["sent", "rejected", "ghosted", "offer"].map(isSentStep), [true, true, true, true]);
    assert.deepEqual(["wishlist", "prep_ready", "prep_approved", "ignored", null, undefined, "n'importe quoi"].map(isSentStep), [false, false, false, false, false, false, false]);
  });

  it("le même employeur, écrit comme ses annonces l'écrivent : casse et espaces ne comptent pas — jamais de ressemblance", () => {
    assert.equal(employerKey("  Millennium "), employerKey("millennium"));
    assert.equal(employerKey("Brown  Brothers\tHarriman"), "brown brothers harriman");
    assert.notEqual(employerKey("Millennium"), employerKey("Millennium Management"));
    assert.equal(employerKey(null), "");
  });

  it("par employeur : le plafond le plus strict lu dans une de ses annonces, et ses candidatures déjà parties", () => {
    const caps = employerCaps([
      { company: "Millennium", applyLimit: { max: 3, quote: "a maximum of 3 applications" }, sent: false },
      { company: " millennium ", applyLimit: { max: 2, quote: QUOTE }, sent: true },
      { company: "Millennium", applyLimit: null, sent: true },
      { company: "Millennium", sent: false },
      { company: "Acme", sent: true },
    ]);
    // Le nom montré est celui de l'annonce qui porte le plafond retenu, tel qu'elle l'écrit.
    assert.deepEqual([...caps], [["millennium", { company: "millennium", max: 2, quote: QUOTE, sent: 2 }]]);
  });

  it("un plafond sans sa phrase, ou hors de toute vraisemblance, n'en est pas un", () => {
    const caps = employerCaps([
      { company: "A", applyLimit: { max: 2, quote: "  " }, sent: false },
      { company: "B", applyLimit: { max: 0, quote: QUOTE }, sent: false },
      { company: "C", applyLimit: { max: 2.5, quote: QUOTE }, sent: false },
      { company: "", applyLimit: { max: 2, quote: QUOTE }, sent: false },
    ]);
    assert.equal(caps.size, 0);
  });
});
