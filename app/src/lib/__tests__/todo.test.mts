import { test } from "node:test";
import assert from "node:assert/strict";
import { dueActions, shortDeadlines } from "../dashboard.ts";
import { autoTasks, cleanTodoText, isAutoKey, openAutoTasks, parseTodoState, splitItems, staleAcks, TODO_TEXT_MAX } from "../todo.ts";
import { NO_APPLY } from "../types.ts";
import type { Application, ApplicationEvent, Opportunity } from "../types.ts";

const TODAY = "2026-07-13";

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

test("texte d'une tâche : nettoyé, borné, jamais vide", () => {
  assert.equal(cleanTodoText("  Appeler\tLéa \n demain  "), "Appeler Léa demain");
  assert.equal(cleanTodoText("   "), null);
  assert.equal(cleanTodoText("a\u0000b"), "a b");
  assert.equal(cleanTodoText("x".repeat(400))!.length, TODO_TEXT_MAX);
});

test("clé de tâche auto : la forme de la base", () => {
  assert.ok(isAutoKey("relance:app-op-002:2026-07-12"));
  assert.ok(isAutoKey("reponse:3f2a1c9e-0000-4000-8000-000000000000:2026-07-12"));
  assert.ok(!isAutoKey("Relance:x"));
  assert.ok(!isAutoKey("relance:"));
  assert.ok(!isAutoKey("relance:a b"));
  assert.ok(!isAutoKey(42));
});

test("lecture tolérante : ce qui n'a pas la forme est écarté", () => {
  assert.deepEqual(parseTodoState(null), { items: [], acks: {} });
  assert.deepEqual(parseTodoState("nope"), { items: [], acks: {} });
  const state = parseTodoState({
    items: [
      { id: "1", text: " Préparer le CV ", createdAt: "2026-07-12T08:00:00Z", doneAt: null },
      { id: "1", text: "doublon", createdAt: "2026-07-12T08:00:00Z" },
      { id: "2", text: "   ", createdAt: "2026-07-12T08:00:00Z" },
      { id: 3, text: "id invalide", createdAt: "x" },
      { id: "4", text: "Fait", createdAt: "2026-07-11T08:00:00Z", doneAt: "2026-07-12T09:00:00Z" },
    ],
    acks: { "relance:app-1:2026-07-12": "2026-07-12T10:00:00Z", "pas une clé": "x", "offre:app-2": 3 },
  });
  assert.deepEqual(state.items.map((i) => [i.id, i.text, i.doneAt]), [["1", "Préparer le CV", null], ["4", "Fait", "2026-07-12T09:00:00Z"]]);
  assert.deepEqual(Object.keys(state.acks), ["relance:app-1:2026-07-12"]);
});

test("tâches auto : relance due, dossier prêt, réponse, offre, test, entretien, date limite demain", () => {
  const opps = Object.fromEntries(
    [
      opp("rel", { company: "Hugging Face" }),
      opp("later", { company: "DeepMind" }),
      opp("dos", { company: "Pinterest" }),
      opp("rep", { company: "Cohere" }),
      opp("off", { company: "Spotify" }),
      opp("oa", { company: "Jane Street" }),
      opp("itw", { company: "Mistral AI" }),
      opp("sig", { company: "Figma", deadline: "2026-07-14" }),
      opp("sig2", { company: "Stripe", deadline: "2026-07-20" }),
    ].map((o) => [o.id, o]),
  );
  const apps: Record<string, Application> = {
    rel: app("rel", { status: "applied", appliedAt: "2026-06-25" }),
    later: app("later", { status: "applied", appliedAt: "2026-07-10" }),
    dos: app("dos", { status: "saved", applyStatus: "ready" }),
    rep: app("rep", { status: "replied", appliedAt: "2026-07-01", lastContactAt: "2026-07-12" }),
    off: app("off", { status: "offer", appliedAt: "2026-06-01" }),
    oa: app("oa", { status: "interview", appliedAt: "2026-07-01" }),
    itw: app("itw", { status: "interview", appliedAt: "2026-07-01" }),
  };
  const ev = (id: string, applicationId: string, step: string, occurredAt: string, dueAt: string | null = null): ApplicationEvent => ({
    id, applicationId, step, occurredAt, dueAt, note: null, link: null, source: "manual", createdAt: "2026-07-10T09:00:00Z",
  });
  const events = {
    "app-oa": [ev("e1", "app-oa", "oa", "2026-07-11T09:00:00Z", "2026-07-14")],
    "app-itw": [ev("e2", "app-itw", "tech_interview", "2026-07-13T15:00:00Z")],
  };
  const actions = dueActions(apps, events, opps, TODAY, "local");
  const deadlines = shortDeadlines(Object.values(opps), apps, TODAY);
  const tasks = autoTasks({ actions, deadlines, today: TODAY });
  assert.deepEqual(
    tasks.map((t) => [t.key, t.text, t.due]),
    [
      // Par échéance, puis par ordre alphabétique du geste.
      ["relance:app-rel:2026-07-05", "Relancer", "2026-07-05"],
      ["entretien:app-itw:2026-07-13", "Préparer l'entretien", "2026-07-13"],
      ["offre:app-off", "Répondre à l'offre", "2026-07-13"],
      ["dossier:app-dos:prep_ready", "Valider le dossier", "2026-07-13"],
      ["test:app-oa:2026-07-14", "Passer le test en ligne", "2026-07-14"],
      ["limite:sig:2026-07-14", "Postuler ou ignorer", "2026-07-14"],
      ["reponse:app-rep:2026-07-12", "Traiter la réponse", null],
    ],
  );
  assert.equal(tasks[0].detail, "Hugging Face · Poste rel");
  assert.deepEqual(tasks[3].open, { opportunityId: "dos", focus: "dossier" });
  // Une tâche vue (cochée) n'est plus proposée ; une autre échéance la ramènerait sous une autre clé.
  assert.equal(openAutoTasks(tasks, { "relance:app-rel:2026-07-05": "2026-07-13T08:00:00Z" })[0].key, "entretien:app-itw:2026-07-13");
});

test("tâches de la personne : ouvertes d'abord (plus anciennes en tête), faites ensuite", () => {
  const { open, done } = splitItems([
    { id: "b", text: "B", createdAt: "2026-07-12T10:00:00Z", doneAt: null },
    { id: "a", text: "A", createdAt: "2026-07-11T10:00:00Z", doneAt: null },
    { id: "c", text: "C", createdAt: "2026-07-10T10:00:00Z", doneAt: "2026-07-12T08:00:00Z" },
    { id: "d", text: "D", createdAt: "2026-07-10T10:00:00Z", doneAt: "2026-07-13T08:00:00Z" },
  ]);
  assert.deepEqual(open.map((i) => i.id), ["a", "b"]);
  assert.deepEqual(done.map((i) => i.id), ["d", "c"]);
});

test("les clés vues d'une tâche disparue depuis plus de 30 jours sont oubliées", () => {
  const stale = staleAcks(
    { "relance:app-1:2026-05-01": "2026-05-02T08:00:00Z", "relance:app-2:2026-07-01": "2026-07-02T08:00:00Z", "offre:app-3": "2026-05-01T08:00:00Z" },
    [{ key: "offre:app-3", text: "", detail: "", due: null, open: { opportunityId: "x", focus: null } }],
    "2026-07-13T08:00:00Z",
  );
  assert.deepEqual(stale, ["relance:app-1:2026-05-01"]);
});

test("le rappel d'une préparation entre dans « À faire » une semaine avant sa date, et y reste tant qu'il n'est pas coché", () => {
  const prep = [{ companyKey: "acme-capital", name: "Acme Capital", remindOn: "2026-07-20" }];
  const at = (today: string) => autoTasks({ actions: [], deadlines: [], today, prep });
  assert.deepEqual(at("2026-07-12"), []);
  assert.deepEqual(at("2026-07-13"), [
    {
      key: "prepa:acme-capital:2026-07-20",
      text: "Préparer les candidatures",
      detail: "Acme Capital",
      due: "2026-07-20",
      open: { href: "/entrainement/preparation/acme-capital" },
    },
  ]);
  assert.equal(at("2026-08-30").length, 1);
});
