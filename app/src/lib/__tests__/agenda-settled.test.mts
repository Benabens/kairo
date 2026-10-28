import { test } from "node:test";
import assert from "node:assert/strict";
import { settledReason } from "../agenda/settled.ts";
import type { ApplicationEvent, ApplicationStatus } from "../types.ts";

const ev = (step: string, occurredAt: string): ApplicationEvent => ({
  id: `${step}-${occurredAt}`,
  applicationId: "app-1",
  step,
  occurredAt,
  dueAt: null,
  note: null,
  link: null,
  source: "email",
  createdAt: occurredAt,
});
const app = (status: ApplicationStatus) => ({ status });
const test_ = { kind: "test" as const };
const interview = { kind: "interview" as const };

test("candidature close (refus, sans nouvelles, ignorée) : son test et son entretien sont derrière elle", () => {
  for (const s of ["rejected", "ghosted", "ignored"] as const) {
    assert.equal(settledReason(test_, app(s), []), "Candidature close");
    assert.equal(settledReason(interview, app(s), []), "Candidature close");
  }
  assert.equal(settledReason(test_, app("offer"), []), "Offre reçue");
});

test("un test est fait quand une étape plus loin est notée après le dernier test", () => {
  const oa = ev("oa", "2026-10-13T09:00:00Z");
  assert.equal(settledReason(test_, app("interview"), [oa, ev("tech_interview", "2026-10-21T12:00:00Z")]), "Étape suivante notée");
  // Un nouveau test après l'entretien : il reste à faire.
  assert.equal(settledReason(test_, app("interview"), [oa, ev("tech_interview", "2026-10-21T12:00:00Z"), ev("oa", "2026-10-27T09:00:00Z")]), null);
  // Rien après le test, ou pas de test noté : rien n'est déduit.
  assert.equal(settledReason(test_, app("interview"), [oa]), null);
  assert.equal(settledReason(test_, app("interview"), [ev("tech_interview", "2026-10-21T12:00:00Z")]), null);
});

test("un entretien ou une autre échéance d'une candidature en cours ne se déduit jamais", () => {
  assert.equal(settledReason(interview, app("interview"), [ev("tech_interview", "2026-10-21T12:00:00Z"), ev("final_round", "2026-10-25T12:00:00Z")]), null);
  assert.equal(settledReason({ kind: "autre" }, app("rejected"), []), null);
  assert.equal(settledReason(test_, null, []), null);
});
