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
