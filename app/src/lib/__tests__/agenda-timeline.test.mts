import { test } from "node:test";
import assert from "node:assert/strict";
import { echeanceOfStep, echeancesFromTimeline } from "../agenda/timeline.ts";
import type { ApplicationEvent } from "../types.ts";

const TODAY = "2026-10-20";

const ev = (over: Partial<ApplicationEvent>): ApplicationEvent => ({
  id: "ev-1",
  applicationId: "app-1",
  step: "oa",
  occurredAt: "2026-10-19T12:00:00.000Z",
  dueAt: null,
  note: null,
  link: null,
  source: "manual",
  createdAt: "2026-10-19T12:00:00.000Z",
  ...over,
});

test("un test en ligne « à faire avant le » devient une échéance à rendre, au jour", () => {
  const d = echeanceOfStep(ev({ dueAt: "2026-10-23T00:00:00.000Z", link: "https://hr.example/t", note: "90 min" }), "Fjord Trading", TODAY);
  assert.deepEqual(
    d && [d.kind, d.title, d.company, d.timing, d.precision, d.dueDay, d.link, d.note, d.source, d.sourceKey],
    ["test", "Test en ligne", "Fjord Trading", "before", "day", "2026-10-23", "https://hr.example/t", "90 min", "manual", "event:ev-1"],
  );
});

test("un entretien fixé à une date à venir devient un rendez-vous ; passé ou sans date à rendre : rien", () => {
  const d = echeanceOfStep(ev({ step: "tech_interview", occurredAt: "2026-10-27T12:00:00.000Z" }), "Nordlys", TODAY);
  assert.deepEqual(d && [d.kind, d.title, d.timing, d.dueDay], ["interview", "Entretien technique", "at", "2026-10-27"]);
  assert.equal(echeanceOfStep(ev({ step: "tech_interview", occurredAt: "2026-10-12T12:00:00.000Z" }), "Nordlys", TODAY), null);
  assert.equal(echeanceOfStep(ev({ step: "oa" }), "Nordlys", TODAY), null);
  assert.equal(echeanceOfStep(ev({ step: "sent", occurredAt: "2026-10-27T12:00:00.000Z" }), "Nordlys", TODAY), null);
  // Une étape lue dans un e-mail : son échéance est écrite par le suivi des e-mails, pas ici.
  assert.equal(echeanceOfStep(ev({ dueAt: "2026-10-23T00:00:00.000Z", source: "email" }), "Nordlys", TODAY), null);
});

test("sans la 160 : les rendez-vous à venir de la timeline, lus comme des échéances (jamais deux fois)", () => {
  const list = echeancesFromTimeline({
    events: { "app-1": [ev({ dueAt: "2026-10-23T00:00:00.000Z" }), ev({ id: "ev-2", step: "final_round", occurredAt: "2026-10-28T12:00:00.000Z" })] },
    applications: [{ id: "app-1", opportunityId: "op-1", status: "interview" }],
    companyOf: () => "Fjord Trading",
    today: TODAY,
  });
  assert.deepEqual(list.map((e) => [e.id, e.kind, e.dueDay, e.applicationId]), [
    ["event:ev-1", "test", "2026-10-23", "app-1"],
    ["event:ev-2", "interview", "2026-10-28", "app-1"],
  ]);
  const archived = echeancesFromTimeline({
    events: { "app-1": [ev({ dueAt: "2026-10-23T00:00:00.000Z" })] },
    applications: [{ id: "app-1", opportunityId: "op-1", status: "rejected" }],
    companyOf: () => "Fjord Trading",
    today: TODAY,
  });
  assert.deepEqual(archived, []);
});
