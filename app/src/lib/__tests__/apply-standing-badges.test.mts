import assert from "node:assert/strict";
import test from "node:test";

import { inboxMarkOf, parseApplyStanding } from "../apply-standing";

test("les faits SQL deviennent les trois badges de candidature", () => {
  const standing = parseApplyStanding({
    appliedCompany: null,
    flag: null,
    apply: {
      url: "https://www.amazon.jobs/content/en/how-we-hire/apply",
      via: "direct",
      platform: "amazon",
      accountRequired: true,
    },
    badges: { visaRequired: true, videoRequired: true },
  });

  assert.ok(standing);
  assert.deepEqual(inboxMarkOf(standing, "Amazon", "2026-11-07"), {
    applied: null,
    flag: null,
    account: "Compte requis (Amazon)",
    visa: "Visa à obtenir",
    video: "Vidéo requise",
  });
});

test("la phrase d'une firme garde sa casse sans ponctuation parasite", () => {
  const standing = parseApplyStanding({
    appliedCompany: null,
    flag: { kind: "forbidden", count: null, max: null, until: null, months: null, quote: ". IF YOU HAVE ALREADY APPLIED", url: null, source: "posting" },
    apply: { url: null, via: null, platform: null, accountRequired: false },
    badges: { visaRequired: false, videoRequired: false },
  });
  assert.ok(standing);
  assert.equal(inboxMarkOf(standing, "IMC", "2026-11-15").flag?.detail, "Annonce de la firme : « IF YOU HAVE ALREADY APPLIED »");
});
