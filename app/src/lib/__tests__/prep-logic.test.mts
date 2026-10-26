import { test } from "node:test";
import assert from "node:assert/strict";
import { daysInWords, reminderFor, roundStanding, weekProgress } from "../prep/logic.ts";
import type { Round } from "../prep/types.ts";

const round = (reliability: Round["reliability"]): Round => ({
  slug: "test-en-ligne", title: "Test en ligne", kind: "online_test", reliability, summary: "", sources: [], facts: [], practiceTags: [],
});

test("un tour que j'ai passé est vérifié pour moi, avec la date de mon entretien — jamais pour un autre", () => {
  const mine = [{ id: "iv-1", heldOn: "2026-10-19", prepRoundKey: "acme-capital:test-en-ligne" }];
  assert.deepEqual(roundStanding(round("candidates"), "acme-capital", mine), { level: "passed", interviewId: "iv-1", heldOn: "2026-10-19" });
  assert.deepEqual(roundStanding(round("candidates"), "acme-capital", []), { level: "candidates" });
  assert.deepEqual(roundStanding(round("official"), "acme-capital", []), { level: "official" });
  // Un entretien rattaché à un autre tour ne compte pas.
  assert.deepEqual(roundStanding(round("official"), "acme-capital", [{ ...mine[0], prepRoundKey: "acme-capital:final" }]), { level: "official" });
});

test("le rappel : deux semaines avant la prochaine ouverture officielle des candidatures", () => {
  assert.deepEqual(reminderFor({ opensOn: "08-03", openings: ["2026-08-10"], tests: ["2026-10-19"] }, "2026-10-20"), {
    date: "2027-07-20", basis: "official", from: "2027-08-03",
  });
  // Encore à venir cette année : c'est celle-là.
  assert.deepEqual(reminderFor({ opensOn: "08-03", openings: [], tests: [] }, "2026-06-01")?.date, "2026-07-20");
});

test("sans date officielle : d'après l'ouverture de mon offre de cette année, sinon d'après mon test", () => {
  assert.deepEqual(reminderFor({ openings: ["2026-09-01", "2026-08-15"], tests: ["2026-10-19"] }, "2026-10-20"), {
    date: "2027-08-18", basis: "opening", from: "2026-09-01",
  });
  // Le test tombe environ un mois après l'ouverture : rappel à l'ouverture attendue moins deux semaines.
  assert.deepEqual(reminderFor({ openings: [], tests: ["2026-10-19"] }, "2026-10-20"), {
    date: "2027-09-05", basis: "test", from: "2026-10-19",
  });
  assert.equal(reminderFor({ openings: [], tests: [] }, "2026-10-20"), null);
});

test("la semaine en cours : ce qui est fait, ce qui reste, par chose à travailler", () => {
  const items = [{ id: "a", perWeek: 2 }, { id: "b", perWeek: 3 }, { id: "c", perWeek: null }];
  const sessions = [
    { itemId: "a", doneOn: "2026-10-19" }, // lundi
    { itemId: "a", doneOn: "2026-10-25" }, // dimanche
    { itemId: "a", doneOn: "2026-10-18" }, // semaine d'avant
    { itemId: "b", doneOn: "2026-10-20" },
    { itemId: "c", doneOn: "2026-10-21" },
  ];
  assert.deepEqual(weekProgress(items, sessions, "2026-10-21"), {
    weekStart: "2026-10-19",
    items: { a: { done: 2, target: 2 }, b: { done: 1, target: 3 }, c: { done: 1, target: null } },
    done: 4,
    target: 5,
    total: 5,
  });
});

test("les délais du rappel se disent en mots, comme à l'écran", () => {
  assert.deepEqual([7, 14, 30, 10].map(daysInWords), ["une semaine", "deux semaines", "un mois", "10 jours"]);
});
