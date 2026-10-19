import { test } from "node:test";
import assert from "node:assert/strict";
import { linkEffect, stepAfterLink, stepOfKind } from "../interviews/link.ts";
import { NO_APPLY } from "../types.ts";
import type { Application } from "../types.ts";
import type { ApplicationEvent, ApplicationStatus } from "../types.ts";

const event = (step: string, occurredAt: string): ApplicationEvent => ({
  id: `e-${step}-${occurredAt}`,
  applicationId: "app-1",
  step,
  occurredAt,
  dueAt: null,
  note: null,
  link: null,
  source: "manual",
  createdAt: occurredAt,
});

const interview = { kind: "online_test" as const, heldOn: "2026-03-02", title: "Order Book Assessment" };

test("rattaché à une candidature envoyée, un test en ligne devient l'étape « Test en ligne » du jour et la carte passe en Entretien", () => {
  assert.deepEqual(linkEffect("applied", [event("sent", "2026-02-20T12:00:00.000Z")], interview), {
    step: "oa",
    occurredAt: "2026-03-02T12:00:00.000Z",
    note: "Order Book Assessment",
    moveCard: true,
  });
});

test("une offre, un refus ou une candidature écartée gardent leur colonne : l'étape s'ajoute à l'historique", () => {
  for (const status of ["offer", "rejected", "ghosted", "ignored"] as ApplicationStatus[]) {
    assert.equal(linkEffect(status, [], interview)?.moveCard, false, status);
  }
  for (const status of ["saved", "applied", "followed_up", "replied", "interview"] as ApplicationStatus[]) {
    assert.equal(linkEffect(status, [], interview)?.moveCard, true, status);
  }
});

test("la même étape déjà notée ce jour-là n'est pas doublée", () => {
  assert.equal(linkEffect("interview", [event("oa", "2026-03-02T08:30:00.000Z")], interview), null);
  assert.notEqual(linkEffect("interview", [event("oa", "2026-03-01T08:30:00.000Z")], interview), null);
});

test("chaque type d'entretien a son étape de timeline", () => {
  assert.deepEqual(
    (["online_test", "phone_screen", "technical", "behavioral", "case_study", "final_round", "other"] as const).map(stepOfKind),
    ["oa", "phone_screen", "tech_interview", "tech_interview", "tech_interview", "final_round", "tech_interview"],
  );
});

const app = (status: ApplicationStatus): Application => ({
  id: "app-1", opportunityId: "o-1", status, appliedAt: null, lastContactAt: null, nextAction: null, nextActionDate: null,
  notes: null, captures: [], currentStep: null, nextDueAt: null, ...NO_APPLY,
});

test("une candidature refusée reste refusée, même si l'entretien rattaché est daté après le refus", () => {
  const events = [event("sent", "2026-02-20T12:00:00.000Z"), event("rejected", "2026-02-28T12:00:00.000Z")];
  const effect = linkEffect("rejected", events, interview);
  assert.ok(effect);
  assert.equal(stepAfterLink(app("rejected"), events, effect), "rejected");
});

test("une candidature envoyée passe à l'étape de l'entretien", () => {
  const events = [event("sent", "2026-02-20T12:00:00.000Z")];
  const effect = linkEffect("applied", events, interview);
  assert.ok(effect);
  assert.equal(stepAfterLink(app("applied"), events, effect), "oa");
});
