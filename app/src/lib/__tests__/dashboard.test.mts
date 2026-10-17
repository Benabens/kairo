import { test } from "node:test";
import assert from "node:assert/strict";
import {
  activityFeed,
  answeredPerDay,
  countPerDay,
  dayKeys,
  dueActions,
  dueNowCount,
  filterFeed,
  matchesFeed,
  remainingLabel,
  responseStats,
  sentPerDay,
  sparkArea,
  sparkPath,
  weekDelta,
  weekdayLabel,
} from "../dashboard.ts";
import { NO_APPLY } from "../types.ts";
import type { Activity, Application, Opportunity, ScrapeRun } from "../types.ts";

const TODAY = "2026-07-13";

const app = (id: string, over: Partial<Application>): Application => ({
  id: `app-${id}`,
  opportunityId: id,
  status: "applied",
  appliedAt: null,
  lastContactAt: null,
  nextAction: null,
  nextActionDate: null,
  notes: null,
  captures: [],
  currentStep: null,
  nextDueAt: null,
  ...NO_APPLY,
  ...over,
});
const opp = (id: string, over: Partial<Opportunity> = {}): Opportunity => ({
  id,
  space: "stages",
  kind: "internship",
  title: `Poste ${id}`,
  company: `Société ${id}`,
  companyDomain: null,
  location: "Paris",
  remote: false,
  url: `https://x.test/${id}`,
  description: null,
  salaryMin: null,
  salaryMax: null,
  currency: null,
  source: "custom:test",
  postedAt: "2026-07-10",
  deadline: null,
  startsAt: null,
  endsAt: null,
  score: 88,
  scoreReason: "ok",
  scrapedAt: "2026-07-13T06:10:00Z",
  ...over,
});

test("jours : 14 clés qui finissent aujourd'hui, libellés français", () => {
  const days = dayKeys(TODAY, 14);
  assert.equal(days.length, 14);
  assert.equal(days[13], TODAY);
  assert.equal(days[0], "2026-06-30");
  assert.equal(weekdayLabel(TODAY), "Lun");
  assert.equal(weekdayLabel("2026-07-19"), "Dim");
});

test("effectif par jour : lu au jour de Paris, hors fenêtre ignoré", () => {
  const days = dayKeys(TODAY, 3);
  // 23:30 UTC le 12 = 01:30 à Paris le 13.
  assert.deepEqual(countPerDay(["2026-07-12T23:30:00Z", "2026-07-11", "2026-07-11T08:00:00Z", "2026-01-01", null], days), [2, 0, 1]);
});

test("envoyées, réponses et taux : la Wishlist et l'ignoré ne comptent pas", () => {
  const apps = [
    app("a", { status: "applied", appliedAt: "2026-07-13" }),
    app("b", { status: "replied", appliedAt: "2026-07-10", lastContactAt: "2026-07-12" }),
    app("c", { status: "saved", appliedAt: null }),
    app("d", { status: "ignored", appliedAt: "2026-07-01" }),
    app("e", { status: "rejected", appliedAt: "2026-07-02", lastContactAt: "2026-07-05" }),
    app("f", { status: "ghosted", appliedAt: "2026-06-20" }),
  ];
  const days = dayKeys(TODAY, 14);
  assert.equal(sentPerDay(apps, days).reduce((s, v) => s + v, 0), 3); // « f » est hors des 14 jours
  assert.deepEqual(responseStats(apps), { sent: 4, answered: 2, rate: 50 });
  assert.equal(answeredPerDay(apps, days)[days.indexOf("2026-07-12")], 1);
  assert.deepEqual(responseStats([]), { sent: 0, answered: 0, rate: null });
});

test("semaine contre semaine : un écart en effectif", () => {
  assert.deepEqual(weekDelta([1, 0, 0, 0, 0, 0, 1, 2, 0, 0, 0, 0, 0, 3]), { thisWeek: 5, lastWeek: 2, delta: 3 });
  assert.deepEqual(weekDelta([4, 4, 4]), { thisWeek: 12, lastWeek: 0, delta: 12 });
});

test("prochaines actions : l'urgence d'abord, la cloche compte retard + aujourd'hui", () => {
  const apps = {
    "op-1": app("op-1", { status: "applied", appliedAt: "2026-06-20" }), // relance due le 30/06 : en retard
    "op-2": app("op-2", { status: "applied", appliedAt: "2026-07-03" }), // relance le 13/07 : aujourd'hui
    "op-3": app("op-3", { status: "applied", appliedAt: "2026-07-10" }), // le 20/07 : cette semaine
    "op-4": app("op-4", { status: "rejected", appliedAt: "2026-07-01" }), // rien
  };
  const opps = Object.fromEntries(Object.keys(apps).map((id) => [id, opp(id)]));
  const actions = dueActions(apps, {}, opps, TODAY, "local");
  assert.deepEqual(actions.map((x) => x.o.id), ["op-1", "op-2", "op-3"]);
  assert.deepEqual(actions.map((x) => x.next.urgency), ["overdue", "today", "week"]);
  assert.equal(dueNowCount(actions), 2);
});

test("échéance en clair", () => {
  assert.deepEqual(remainingLabel("2026-07-15", TODAY), { text: "2 j restants", tone: "warn" });
  assert.deepEqual(remainingLabel("2026-07-25", TODAY), { text: "12 j restants", tone: "" });
  assert.deepEqual(remainingLabel("2026-07-13", TODAY), { text: "aujourd'hui", tone: "danger" });
  assert.deepEqual(remainingLabel("2026-07-14T09:00:00Z", TODAY), { text: "demain", tone: "warn" });
  assert.deepEqual(remainingLabel("2026-07-10", TODAY), { text: "en retard de 3 j", tone: "danger" });
  assert.deepEqual(remainingLabel(null, TODAY), { text: "sans date", tone: "" });
});

test("fil d'activité : journaux, scans et nouveaux signaux, du plus récent au plus ancien", () => {
  const applications = { "op-1": app("op-1", { status: "interview", appliedAt: "2026-07-04" }) };
  const opportunities = { "op-1": opp("op-1", { company: "Mistral AI" }), "op-9": opp("op-9", { score: 93, company: "Figma", scrapedAt: "2026-07-13T06:10:00Z" }), "op-8": opp("op-8", { score: 65, scrapedAt: "2026-07-13T06:10:00Z" }) };
  const activities: Record<string, Activity[]> = {
    "app-op-1": [
      { id: "act-1", applicationId: "app-op-1", type: "reply", content: "Créneau proposé.", createdAt: "2026-07-11T14:22:00Z" },
      { id: "act-2", applicationId: "app-op-1", type: "status_change", content: "Passé en Entretien → Entretien.", createdAt: "2026-07-11T14:25:00Z" },
    ],
  };
  const runs: ScrapeRun[] = [{ id: "run-1", startedAt: "2026-07-13T06:00:00Z", finishedAt: null, trigger: "cron", newCount: 12, scoredCount: 12, alertsSent: 0, errors: [] }];
  const feed = activityFeed({ activities, applications, opportunities, signals: [opportunities["op-9"], opportunities["op-8"]], runs, lastVisitAt: "2026-07-07T12:00:00Z" });
  assert.deepEqual(feed.map((f) => f.id), ["sig-op-9", "run-run-1", "act-2", "act-1"]);
  assert.equal(feed[0].title, "Nouveau signal 93 · Figma");
  assert.equal(feed[1].detail, "12 nouvelles offres");
  assert.equal(feed[2].title, "Entretien · Mistral AI");
  assert.equal(feed[2].detail, "Passé en Entretien");
  assert.equal(feed[3].title, "Réponse de Mistral AI");
  // Périodes et recherche.
  assert.deepEqual(filterFeed(feed, "today", TODAY).map((f) => f.id), ["sig-op-9", "run-run-1"]);
  assert.deepEqual(filterFeed(feed, "yesterday", TODAY), []);
  assert.equal(filterFeed(feed, "week", TODAY).length, 4);
  assert.equal(feed.filter((f) => matchesFeed(f, "mistral")).length, 2);
  assert.equal(feed.filter((f) => matchesFeed(f, "")).length, 4);
});

test("courbe : un chemin par point, l'aplat se referme sur la ligne de base", () => {
  assert.equal(sparkPath([], 10, 10), "");
  assert.equal(sparkPath([2], 10, 10), "M5.0 2.0");
  assert.equal(sparkPath([0, 2, 1], 100, 20, 0), "M0.0 20.0 L50.0 0.0 L100.0 10.0");
  assert.equal(sparkArea([0, 2], 100, 20, 0), "M0.0 20.0 L100.0 0.0 L100 20 L0 20 Z");
});
