import { test } from "node:test";
import assert from "node:assert/strict";
import {
  bestOffers,
  dayLabel,
  daysBetween,
  dueActions,
  groupByDay,
  nextDays,
  outcomeCounts,
  progressFeed,
  remainingLabel,
  shortDeadlines,
  timeOf,
  weekdayLabel,
} from "../dashboard.ts";
import { agendaEntries, todayAgenda } from "../agenda/agenda.ts";
import { echeancesFromTimeline } from "../agenda/timeline.ts";
import { NO_APPLY } from "../types.ts";
import type { Application, ApplicationEvent, Opportunity } from "../types.ts";

const TODAY = "2026-07-13"; // un lundi

const app = (id: string, over: Partial<Application> = {}): Application => ({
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
  score: 80,
  scoreReason: "ok",
  scrapedAt: "2026-07-12T06:10:00Z",
  ...over,
});
const ev = (id: string, applicationId: string, step: string, occurredAt: string, over: Partial<ApplicationEvent> = {}): ApplicationEvent => ({
  id,
  applicationId,
  step,
  occurredAt,
  dueAt: null,
  note: null,
  link: null,
  source: "manual",
  createdAt: "2026-07-10T09:00:00Z",
  ...over,
});
const byId = (list: Opportunity[]) => Object.fromEntries(list.map((o) => [o.id, o]));

test("jours : écarts, libellés, heures", () => {
  assert.equal(daysBetween(TODAY, "2026-07-15"), 2);
  assert.equal(daysBetween(TODAY, "2026-07-12T23:30:00Z"), 0); // 01:30 à Paris le 13
  assert.deepEqual(nextDays(TODAY, 3), ["2026-07-13", "2026-07-14", "2026-07-15"]);
  assert.equal(weekdayLabel(TODAY), "Lun");
  assert.equal(dayLabel(TODAY, TODAY), "Aujourd'hui");
  assert.equal(dayLabel("2026-07-14", TODAY), "Demain");
  assert.equal(dayLabel("2026-07-15", TODAY), "Mer. 15 juil.");
  assert.equal(timeOf("2026-07-15T08:30:00Z"), "10:30");
  assert.equal(timeOf("2026-07-15"), null);
  assert.equal(timeOf("2026-07-14T22:00:00Z"), null); // minuit à Paris : pas d'heure
});

test("échéance en clair", () => {
  assert.deepEqual(remainingLabel("2026-07-15", TODAY), { text: "2 j restants", tone: "warn" });
  assert.deepEqual(remainingLabel("2026-07-25", TODAY), { text: "12 j restants", tone: "" });
  assert.deepEqual(remainingLabel(TODAY, TODAY), { text: "aujourd'hui", tone: "danger" });
  assert.deepEqual(remainingLabel("2026-07-14T09:00:00Z", TODAY), { text: "demain", tone: "warn" });
  assert.deepEqual(remainingLabel("2026-07-10", TODAY), { text: "en retard de 3 j", tone: "danger" });
  assert.deepEqual(remainingLabel(null, TODAY), { text: "sans date", tone: "" });
});

test("meilleures offres : les mieux notées, pas encore triées", () => {
  const pool = [opp("a", { score: 72 }), opp("b", { score: 95 }), opp("c", { score: 88 }), opp("d", { score: 0 }), opp("e", { score: null }), opp("f", { score: 99 })];
  const apps = { f: app("f", { status: "saved" }) };
  assert.deepEqual(bestOffers(pool, apps, 2).map((o) => o.id), ["b", "c"]);
  assert.deepEqual(bestOffers(pool, apps).map((o) => o.id), ["b", "c", "a"]);
});

test("échéances courtes : date limite tant qu'on n'a pas postulé, événements, rien de mort", () => {
  const pool = [
    opp("sig", { deadline: "2026-07-16" }), // signal, dans 3 j
    opp("wish", { deadline: "2026-07-14" }), // Wishlist, demain
    opp("sent", { deadline: "2026-07-15" }), // déjà envoyée : la date limite ne compte plus
    opp("dead", { deadline: "2026-07-15" }), // refusée
    opp("far", { deadline: "2026-08-30" }), // trop loin
    opp("low", { deadline: "2026-07-15", score: 0 }), // écartée par les règles
    opp("hack", { kind: "hackathon", space: "programmes", startsAt: "2026-07-20", endsAt: "2026-07-22" }),
    opp("now", { kind: "conference", space: "programmes", startsAt: "2026-07-10", endsAt: "2026-07-14" }),
  ];
  const apps = { wish: app("wish", { status: "saved" }), sent: app("sent", { status: "applied" }), dead: app("dead", { status: "rejected" }) };
  const items = shortDeadlines(pool, apps, TODAY);
  assert.deepEqual(
    items.map((d) => [d.o.id, d.what, d.days]),
    [
      ["wish", "candidature", 1],
      ["now", "en_cours", 1],
      ["sig", "candidature", 3],
      ["hack", "debut", 7],
    ],
  );
  assert.equal(items[0].app?.status, "saved");
  assert.equal(items[2].app, null);
});

test("où j'en suis : oui, non, en cours — les dernières nouvelles d'abord, sans la Wishlist", () => {
  const opps = byId([opp("a"), opp("b"), opp("c"), opp("d"), opp("e")]);
  const apps = {
    a: app("a", { status: "interview", appliedAt: "2026-07-01" }),
    b: app("b", { status: "rejected", appliedAt: "2026-06-20", lastContactAt: "2026-07-12" }),
    c: app("c", { status: "applied", appliedAt: "2026-07-08" }),
    d: app("d", { status: "saved" }),
    e: app("e", { status: "offer", appliedAt: "2026-06-01", lastContactAt: "2026-07-05" }),
  };
  // L'entretien est prévu dans le futur : il compte à sa date de saisie (le 11).
  const events = { "app-a": [ev("e1", "app-a", "tech_interview", "2026-07-15T08:00:00Z", { createdAt: "2026-07-11T10:00:00Z" })] };
  const feed = progressFeed(apps, events, opps);
  assert.deepEqual(
    feed.map((p) => [p.o.id, p.outcome, p.label]),
    [
      ["b", "no", "Refus"],
      ["a", "yes", "Entretien technique"],
      ["c", "pending", "Envoyée"],
      ["e", "yes", "Offre"],
    ],
  );
  assert.deepEqual(outcomeCounts(feed), { yes: 2, no: 1, pending: 1 });
});

test("où j'en suis : une étape écrite après coup compte au jour où elle est arrivée, jamais au jour de sa saisie", () => {
  // Cas réel du 02/11 : le test Susquehanna passé le 29/10, son étape « Test en ligne passé » posée
  // par la règle le 02/11 (fiche ouverte) ; un refus du 24/10 retrouvé le 02/11 par le rejeu du Courrier.
  const opps = byId([opp("sig"), opp("amz")]);
  const apps = {
    sig: app("sig", { status: "interview", appliedAt: "2026-10-16" }),
    amz: app("amz", { status: "rejected", appliedAt: "2026-10-22", lastContactAt: "2026-10-22" }),
  };
  const events = {
    "app-sig": [
      ev("t0", "app-sig", "oa", "2026-10-29T12:00:00Z", { createdAt: "2026-10-29T22:53:49Z" }),
      ev("t1", "app-sig", "oa_done", "2026-10-29T12:00:01Z", { createdAt: "2026-11-02T17:21:46Z" }),
    ],
    "app-amz": [ev("r1", "app-amz", "rejected", "2026-10-24T06:52:16Z", { source: "email", createdAt: "2026-11-02T16:41:30Z" })],
  };
  const feed = progressFeed(apps, events, opps);
  assert.deepEqual(
    feed.map((p) => [p.o.id, p.label, p.at.slice(0, 10)]),
    [
      ["sig", "Test en ligne passé", "2026-10-29"],
      ["amz", "Refus", "2026-10-24"],
    ],
  );
});

test("prochaines actions : l'urgence d'abord, avec l'étape", () => {
  const apps = {
    "op-1": app("op-1", { status: "applied", appliedAt: "2026-06-20" }), // relance due le 30/06 : en retard
    "op-2": app("op-2", { status: "applied", appliedAt: "2026-07-03" }), // relance le 13/07 : aujourd'hui
    "op-3": app("op-3", { status: "applied", appliedAt: "2026-07-10" }), // le 20/07 : cette semaine
    "op-4": app("op-4", { status: "rejected", appliedAt: "2026-07-01" }), // rien
  };
  const actions = dueActions(apps, {}, byId(Object.keys(apps).map((id) => opp(id))), TODAY, "local");
  assert.deepEqual(actions.map((x) => [x.o.id, x.step, x.next.urgency]), [
    ["op-1", "sent", "overdue"],
    ["op-2", "sent", "today"],
    ["op-3", "sent", "week"],
  ]);
});

test("agenda sans la 160 : les étapes datées à venir et les rappels — dans la fenêtre, par jour ; jamais la date limite d'une offre", () => {
  const opps = byId([opp("a", { company: "Mistral AI" }), opp("b", { company: "Cohere" }), opp("x", { deadline: "2026-07-15", company: "Figma" })]);
  const apps = { a: app("a", { status: "interview" }), b: app("b", { status: "replied" }) };
  const events = {
    "app-a": [ev("e1", "app-a", "tech_interview", "2026-07-15T12:00:00Z"), ev("e0", "app-a", "phone_screen", "2026-07-08T12:00:00Z")],
    "app-b": [ev("e2", "app-b", "oa", "2026-07-12T10:00:00Z", { dueAt: "2026-07-14T00:00:00.000Z" })],
  };
  const echeances = echeancesFromTimeline({ events, applications: Object.values(apps), companyOf: (id) => opps[id]?.company ?? null, today: TODAY });
  const entries = agendaEntries({
    echeances,
    reminders: [{ id: "r1", personId: "p1", title: "Anniversaire de Léa", detail: "", dueDate: "2026-07-19" }, { id: "r2", personId: "p2", title: "Loin", detail: "", dueDate: "2026-08-19" }],
    today: TODAY,
    offerOf: (appId) => Object.values(apps).find((x) => x.id === appId)?.opportunityId ?? null,
  });
  const items = todayAgenda(entries, TODAY, 7);
  assert.deepEqual(
    items.map((i) => [i.day, i.kind, i.title, i.detail, i.time]),
    [
      ["2026-07-14", "test", "Test en ligne", "Cohere", null],
      ["2026-07-15", "interview", "Entretien technique", "Mistral AI", null],
      ["2026-07-19", "reminder", "Anniversaire de Léa", "", null],
    ],
  );
  assert.deepEqual(items[0].open, { type: "echeance", id: "event:e2", offer: "b" });
  assert.deepEqual(items[2].open, { type: "contact", id: "p1" });
  assert.deepEqual(groupByDay(items).map((g) => [g.day, g.items.length]), [["2026-07-14", 1], ["2026-07-15", 1], ["2026-07-19", 1]]);
});
