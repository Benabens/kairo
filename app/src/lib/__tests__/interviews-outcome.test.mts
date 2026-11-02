import { test } from "node:test";
import assert from "node:assert/strict";
import { planLink } from "../interviews/link.ts";
import { echeancesOfTest, planTestDone, planTestUndone, testIsBehind, type EcheanceLike, type TestInterview } from "../interviews/outcome.ts";
import type { StepContext } from "../step-plan.ts";
import { currentStepOf, nextActionFor } from "../timeline.ts";
import { NO_APPLY } from "../types.ts";
import type { Application, ApplicationEvent, ApplicationStatus } from "../types.ts";

const event = (step: string, occurredAt: string, extra: Partial<ApplicationEvent> = {}): ApplicationEvent => ({
  id: `e-${step}-${occurredAt}`,
  applicationId: "app-1",
  step,
  occurredAt,
  dueAt: null,
  note: null,
  link: null,
  source: "manual",
  createdAt: occurredAt,
  ...extra,
});

const app = (status: ApplicationStatus, extra: Partial<Application> = {}): Application => ({
  id: "app-1", opportunityId: "o-1", status, appliedAt: "2026-10-10", lastContactAt: "2026-10-10", nextAction: null,
  nextActionDate: null, notes: "mes notes", ...NO_APPLY, updatedAt: "2026-10-20T12:00:00.000Z", ...extra,
});

const ctx = (a: Application, events: ApplicationEvent[], now: string, echeances = true): StepContext => ({
  app: a, events, company: "Susquehanna", venue: "local", now, echeances,
});

const ech = (id: string, extra: Partial<EcheanceLike> = {}): EcheanceLike => ({
  id, kind: "test", doneAt: null, createdAt: "2026-10-24T08:00:00.000Z", dueDay: "2026-10-30", ...extra,
});

// Le cas réel : invitation reçue par e-mail le 24/10 (test à rendre avant le 30/10), test passé le 29/10.
const invitation = event("oa", "2026-10-24T08:00:00.000Z", { dueAt: "2026-10-30T00:00:00.000Z", source: "email", note: "Test en ligne reçu par e-mail" });
const timeline = [event("sent", "2026-10-10T12:00:00.000Z"), invitation];
const codesignal: TestInterview = { kind: "online_test", heldOn: "2026-10-29", outcome: "pending", title: "CodeSignal General Coding Assessment", platform: "CodeSignal" };

test("passé = test en ligne daté d'avant aujourd'hui, ou résultat donné ; jamais annulé, jamais un autre type", () => {
  assert.equal(testIsBehind(codesignal, "2026-10-30"), true);
  assert.equal(testIsBehind(codesignal, "2026-10-29"), false, "le jour même, en attente : peut-être ce soir");
  assert.equal(testIsBehind({ ...codesignal, outcome: "passed" }, "2026-10-29"), true);
  assert.equal(testIsBehind({ ...codesignal, outcome: "no_news" }, "2026-10-01"), true);
  assert.equal(testIsBehind({ ...codesignal, outcome: "cancelled" }, "2026-11-30"), false);
  assert.equal(testIsBehind({ ...codesignal, kind: "technical" }, "2026-11-30"), false);
});

test("Susquehanna : rattaché après coup, le test passé clôt « à passer » et l'échéance du mail, avec une étape qui le dit", () => {
  const now = "2026-10-30T09:00:00.000Z";
  // 1. Le rattachement (règle existante) : l'étape « Test en ligne » du 29/10 — la carte dit « à passer ».
  const link = planLink(ctx(app("interview"), timeline, now), codesignal, "ev-link");
  assert.ok(link);
  assert.equal(link.application.nextAction, "Test en ligne à passer");
  // 2. La règle du test passé, sur la timeline d'après le rattachement.
  const events = [link.event, ...timeline];
  const echeances = [ech("ech-mail"), ech("ech-entretien", { kind: "interview", dueDay: "2026-11-05" })];
  const plan = planTestDone(ctx(link.application, events, now), echeances, codesignal, "ev-done");
  assert.ok(plan);
  assert.equal(plan.event.step, "oa_done");
  assert.equal(plan.event.occurredAt, "2026-10-29T12:00:01.000Z", "juste après l'étape du test, le même jour");
  assert.equal(plan.event.note, "CodeSignal General Coding Assessment. Échéance du test du 30 oct. marquée faite.");
  assert.deepEqual(plan.close, ["ech-mail"], "seule l'échéance de test ; jamais celle d'un entretien");
  assert.equal(plan.ambiguous, 0);
  assert.equal(plan.application.status, "interview");
  assert.equal(plan.application.currentStep, "oa_done");
  assert.equal(plan.application.nextAction, "Attendre la suite, relancer le 8 nov.");
  assert.equal(plan.application.notes, "mes notes", "rien de ce que la personne a écrit");
  assert.equal(plan.echeance, null, "aucune échéance créée");
  // Au rechargement, la carte se relit depuis la timeline : même réponse.
  const after = [plan.event, ...events];
  assert.equal(currentStepOf(plan.application, after), "oa_done");
  assert.equal(nextActionFor(plan.application, after, "2026-10-30")?.label, "Attendre la suite, relancer le 8 nov.");
});

test("idempotent : « Test en ligne passé » déjà noté ce jour-là → rien (une échéance rouverte à la main reste ouverte)", () => {
  const done = event("oa_done", "2026-10-29T12:00:01.000Z");
  assert.equal(planTestDone(ctx(app("interview"), [done, ...timeline], "2026-10-30T09:00:00.000Z"), [ech("ech-mail")], codesignal, "x"), null);
});

test("pas encore passé (le jour même, en attente) ou annulé : rien n'est clos", () => {
  const c = ctx(app("interview"), timeline, "2026-10-29T15:00:00.000Z");
  assert.equal(planTestDone(c, [ech("ech-mail")], codesignal, "x"), null);
  assert.equal(planTestDone(c, [ech("ech-mail")], { ...codesignal, outcome: "cancelled" }, "x"), null);
  // Le résultat donné le jour même suffit.
  const passed = planTestDone(c, [ech("ech-mail")], { ...codesignal, outcome: "passed" }, "x");
  assert.deepEqual(passed?.close, ["ech-mail"]);
  assert.match(passed?.event.note ?? "", /^CodeSignal General Coding Assessment · Réussi\./);
});

test("échéances : test seulement, connues avant le test, à rendre ce jour-là ou après ; deux dates = deux tests possibles, aucune", () => {
  const list = [
    ech("a"),
    ech("b-meme-test-autre-cle"), // la même invitation lue deux fois (clé email: et event:) : même date
    ech("c-apres", { createdAt: "2026-10-30T10:00:00.000Z", dueDay: "2026-11-06" }), // connue après le test : un autre test
    ech("d-avant", { dueDay: "2026-10-20" }), // à rendre avant le jour du test : pas celle-ci
    ech("e-faite", { doneAt: "2026-10-29T18:00:00.000Z" }),
    ech("f-entretien", { kind: "interview" }),
  ];
  assert.deepEqual(echeancesOfTest(list, "2026-10-29", true).matched.map((e) => e.id), ["a", "b-meme-test-autre-cle"]);
  const two = [ech("a"), ech("g", { dueDay: "2026-11-02" })];
  assert.deepEqual(echeancesOfTest(two, "2026-10-29", true), { matched: [], ambiguous: 2 });
  const plan = planTestDone(ctx(app("interview"), timeline, "2026-10-30T09:00:00.000Z"), two, codesignal, "x");
  assert.deepEqual(plan?.close, []);
  assert.match(plan?.event.note ?? "", /2 échéances de test ouvertes à des dates différentes : coche toi-même celle de ce test\./);
});

test("sans la table des échéances (160) : l'étape seule", () => {
  const plan = planTestDone(ctx(app("interview"), timeline, "2026-10-30T09:00:00.000Z", false), [ech("a")], codesignal, "x");
  assert.deepEqual(plan?.close, []);
  assert.equal(plan?.application.nextAction, "Attendre la suite, relancer le 8 nov.");
});

test("une étape plus loin notée après le test : « Test en ligne passé » entre dans l'historique, avant elle, la carte ne recule pas", () => {
  const interview = event("phone_screen", "2026-10-29T12:00:00.000Z", { createdAt: "2026-10-29T13:00:00.000Z" });
  const events = [event("oa", "2026-10-29T08:00:00.000Z"), interview, event("sent", "2026-10-10T12:00:00.000Z")];
  const plan = planTestDone(ctx(app("interview", { currentStep: "phone_screen" }), events, "2026-10-30T09:00:00.000Z"), [], codesignal, "x");
  assert.ok(plan);
  assert.ok(plan.event.occurredAt > "2026-10-29T08:00:00.000Z" && plan.event.occurredAt < "2026-10-29T12:00:00.000Z", plan.event.occurredAt);
  assert.equal(plan.application.currentStep, "phone_screen");
  assert.equal(currentStepOf(plan.application, [plan.event, ...events]), "phone_screen");
  // Une carte refusée reste refusée.
  const refused = [event("rejected", "2026-11-01T12:00:00.000Z"), ...timeline];
  const r = planTestDone(ctx(app("rejected"), refused, "2026-11-02T09:00:00.000Z"), [], codesignal, "x");
  assert.equal(r?.application.status, "rejected");
  assert.equal(currentStepOf(r!.application, [r!.event, ...refused]), "rejected");
});

test("retirer l'étape rouvre les échéances que la règle aurait closes, rien d'autre", () => {
  const done = event("oa_done", "2026-10-29T12:00:01.000Z");
  const list = [ech("a", { doneAt: "2026-10-30T09:00:00.000Z" }), ech("ouverte"), ech("entretien", { kind: "interview", doneAt: "2026-10-30T09:00:00.000Z" })];
  assert.deepEqual(planTestUndone(done, list), ["a"]);
  assert.deepEqual(planTestUndone(event("oa", "2026-10-29T12:00:00.000Z"), list), [], "une autre étape ne rouvre rien");
});
