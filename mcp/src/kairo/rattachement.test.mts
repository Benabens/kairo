/**
 * Rattachement d'un entretien : la copie de la règle de l'app (`generated/link-plan.ts`) est À JOUR
 * (empreinte du regroupement, sinon `npm run sync:link`) et rend EXACTEMENT ce que rend `planLink`
 * de l'app sur une grille de cas. Hors du monorepo (image `mcp/` seule), la source est absente :
 * ces deux tests le disent et passent.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { testCtx } from "../testing/context.js";
import { createFakeClient } from "../testing/fake-supabase.js";
import {
  planLink as generatedPlanLink,
  planTestDone as generatedPlanTestDone,
  STEP_LABELS as generatedStepLabels,
} from "./generated/link-plan.js";
import { type LinkApplicationRow, planLinkFor } from "./rattachement.js";
import { STEP_LABELS as RESSOURCES_STEP_LABELS } from "./ressources.js";

const MCP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const APP_LIB = path.resolve(MCP, "..", "app", "src", "lib");
const absent = !existsSync(path.join(APP_LIB, "interviews", "link.ts")) && "source de l'app absente";

type PlanLink = (ctx: unknown, interview: unknown, eventId: string) => unknown;

const event = (step: string, occurredAt: string, extra: Record<string, unknown> = {}) => ({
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

const app = (status: string, extra: Record<string, unknown> = {}) => ({
  id: "app-1",
  opportunityId: "o-1",
  status,
  appliedAt: "2026-10-01",
  lastContactAt: "2026-10-01",
  nextAction: null,
  nextActionDate: null,
  notes: null,
  applyStatus: null,
  dossier: null,
  dossierHash: null,
  approvedAt: null,
  submittedAt: null,
  applyError: null,
  captures: [],
  currentStep: null,
  nextDueAt: null,
  updatedAt: "2026-10-01T12:00:00.000Z",
  ...extra,
});

/** La grille : colonnes × types × timelines × instants × échéances × lieu. */
function cases() {
  const statuses = ["saved", "applied", "followed_up", "replied", "interview", "offer", "rejected", "ghosted"];
  const kinds = ["online_test", "phone_screen", "technical", "behavioral", "case_study", "final_round", "other"];
  const timelines = [
    [],
    [event("sent", "2026-10-01T12:00:00.000Z")],
    [event("sent", "2026-10-01T12:00:00.000Z"), event("rejected", "2026-10-20T12:00:00.000Z")],
    [event("oa", "2026-10-27T08:00:00.000Z", { dueAt: "2026-10-30T00:00:00.000Z", link: "https://hr.example/test" })],
    [event("tech_interview", "2026-10-27T09:00:00.000Z", { note: "Tour 1" })],
  ];
  const nows = ["2026-10-27T10:00:00.000Z", "2026-10-27T23:30:00.000Z", "2026-10-29T09:00:00.000Z"];
  const out: { ctx: unknown; interview: unknown }[] = [];
  for (const status of statuses)
    for (const kind of kinds)
      for (const events of timelines)
        for (const now of nows)
          for (const echeances of [true, false])
            out.push({
              ctx: { app: app(status), events, company: "Infosys", venue: echeances ? "local" : "cloud", now, echeances },
              interview: {
                kind,
                heldOn: kind === "final_round" ? "2026-11-03" : "2026-10-27",
                title: kind === "other" ? null : "  InStep  ",
              },
            });
  // Une carte au dossier envoyé (submitted) : la règle ne lit pas le dossier.
  out.push({
    ctx: { app: app("applied", { applyStatus: "submitted" }), events: [], company: null, venue: "cloud", now: nows[0], echeances: true },
    interview: { kind: "technical", heldOn: "2026-10-27", title: null },
  });
  return out;
}

describe("règle du rattachement (copie de l'app)", () => {
  it("la copie est à jour (sinon : npm run sync:link)", { skip: absent }, async () => {
    const script = pathToFileURL(path.join(MCP, "scripts", "sync-link.mts")).href;
    const sync = (await import(script)) as {
      bundleLinkPlan: () => Promise<string>;
      fingerprint: (s: string) => string;
      FINGERPRINT_RE: RegExp;
      LINK_PLAN_OUT: string;
    };
    const header = readFileSync(sync.LINK_PLAN_OUT, "utf8").match(sync.FINGERPRINT_RE)?.[1];
    assert.equal(header, sync.fingerprint(await sync.bundleLinkPlan()), "generated/link-plan.ts est périmé : npm run sync:link");
  });

  it("ci-mcp se lance quand l'un des fichiers copiés de l'app change (filtre de chemins)", { skip: absent }, async () => {
    const load = (f: string) => import(pathToFileURL(path.join(MCP, "scripts", f)).href);
    const { linkPlanInputs } = (await load("sync-link.mts")) as { linkPlanInputs: () => Promise<string[]> };
    const { interviewInputInputs } = (await load("sync-interviews.mts")) as { interviewInputInputs: () => Promise<string[]> };
    const workflow = readFileSync(path.resolve(MCP, "..", ".github", "workflows", "ci-mcp.yml"), "utf8");
    const patterns = [...workflow.matchAll(/^\s*-\s*"(app\/[^"]+)"/gm)].map((m) => m[1]);
    const covered = (f: string) => patterns.some((p) => (p.endsWith("/**") ? f.startsWith(p.slice(0, -2)) : f === p));
    // Les trois copies : la règle du rattachement (+ test passé), la saisie, le catalogue de préparation.
    const prep = ["app/src/lib/prep/data/categories.ts", "app/src/lib/prep/data/companies.ts", "app/src/lib/prep/data/exercises.ts"];
    const inputs = [...new Set([...(await linkPlanInputs()), ...(await interviewInputInputs()), ...prep])];
    assert.ok(inputs.length > 8);
    for (const f of ["app/src/lib/interviews/outcome.ts", "app/src/lib/interviews/input.ts", "app/src/lib/interviews/model.ts"]) {
      assert.ok(inputs.includes(f), f);
    }
    assert.deepEqual(
      inputs.filter((f) => !covered(f)),
      [],
      "ajoute ces fichiers aux `paths` de .github/workflows/ci-mcp.yml",
    );
  });

  it("rend exactement ce que rend planLink de l'app, cas par cas", { skip: absent }, async () => {
    const appModule = (await import(pathToFileURL(path.join(APP_LIB, "interviews", "link.ts")).href)) as { planLink: PlanLink };
    const grid = cases();
    assert.ok(grid.length > 1000);
    let plans = 0;
    for (const c of grid) {
      const expected = appModule.planLink(structuredClone(c.ctx), c.interview, "ev-1");
      assert.deepEqual((generatedPlanLink as PlanLink)(structuredClone(c.ctx), c.interview, "ev-1"), expected, JSON.stringify(c));
      if (expected) plans++;
    }
    assert.ok(plans > 0);
  });

  it("règle « test passé » : rend exactement ce que rend planTestDone de l'app, cas par cas", { skip: absent }, async () => {
    const appModule = (await import(pathToFileURL(path.join(APP_LIB, "interviews", "outcome.ts")).href)) as {
      planTestDone: (ctx: unknown, echeances: unknown, interview: unknown, eventId: string) => unknown;
    };
    const statuses = ["applied", "interview", "rejected", "offer"];
    const timelines = [
      [event("sent", "2026-10-10T12:00:00.000Z")],
      [
        event("oa", "2026-10-24T08:00:00.000Z", { dueAt: "2026-10-30T00:00:00.000Z", source: "email" }),
        event("oa", "2026-10-29T12:00:00.000Z"),
      ],
      [event("oa", "2026-10-29T08:00:00.000Z"), event("phone_screen", "2026-10-29T12:00:00.000Z")],
      [event("oa_done", "2026-10-29T12:00:01.000Z")],
    ];
    const ech = (id: string, extra: Record<string, unknown> = {}) => ({
      id,
      kind: "test",
      doneAt: null,
      createdAt: "2026-10-24T08:00:00.000Z",
      dueDay: "2026-10-30",
      ...extra,
    });
    const echeanceSets = [[], [ech("a"), ech("i", { kind: "interview" })], [ech("a"), ech("b", { dueDay: "2026-11-03" })]];
    const outcomes = ["pending", "passed", "rejected", "no_news", "cancelled"];
    const nows = ["2026-10-29T10:00:00.000Z", "2026-10-29T23:30:00.000Z", "2026-10-30T09:00:00.000Z"];
    let n = 0;
    let plans = 0;
    for (const status of statuses)
      for (const events of timelines)
        for (const echeances of echeanceSets)
          for (const outcome of outcomes)
            for (const now of nows)
              for (const kind of ["online_test", "technical"]) {
                const c = { app: app(status), events, company: "Susquehanna", venue: "local", now, echeances: echeances.length > 0 };
                const iv = { kind, heldOn: "2026-10-29", outcome, title: "CodeSignal GCA", platform: "CodeSignal" };
                const expected = appModule.planTestDone(structuredClone(c), echeances, iv, "ev-1");
                assert.deepEqual(generatedPlanTestDone(structuredClone(c), echeances, iv, "ev-1"), expected, JSON.stringify({ c, iv }));
                n++;
                if (expected) plans++;
              }
    assert.ok(n > 1000 && plans > 50, `${n} cas, ${plans} plans`);
  });

  it("les libellés d'étape du MCP sont ceux de l'app (dont « Test en ligne passé »)", () => {
    assert.deepEqual(RESSOURCES_STEP_LABELS, generatedStepLabels);
    assert.equal(RESSOURCES_STEP_LABELS.oa_done, "Test en ligne passé");
  });
});

describe("planLinkFor (lectures sous le jeton, dossier jamais lu)", () => {
  const row = (extra: Partial<LinkApplicationRow> = {}): LinkApplicationRow => ({
    id: "11111111-1111-4111-8111-111111111111",
    opportunity_id: "o-1",
    status: "applied",
    applied_at: "2026-10-01",
    last_contact_at: "2026-10-01",
    next_action: null,
    next_action_date: null,
    apply_status: null,
    apply_error: null,
    approved_at: null,
    submitted_at: null,
    dossier_hash: null,
    current_step: "sent",
    next_due_at: null,
    updated_at: "2026-10-01T12:00:00Z",
    opportunity: { id: "o-1", title: "Summer Intern", company: "Infosys" },
    ...extra,
  });
  const interview = {
    id: "22222222-2222-4222-8222-222222222222",
    application_id: null,
    company: "Infosys",
    role: null,
    title: "InStep",
    kind: "technical",
    held_on: "2026-10-27",
  };
  const db = () => createFakeClient({ application_event: [], echeance: [] }) as never;
  const ctx = testCtx();

  it("calcule la carte comme l'app", async () => {
    const out = await planLinkFor(db(), {
      userId: ctx.user.userId,
      interview,
      app: row(),
      owner: true,
      now: new Date("2026-10-28T09:00:00Z"),
    });
    assert.equal(out.kind, "plan");
    if (out.kind !== "plan" || !out.plan) throw new Error("plan attendu");
    assert.equal(out.plan.application.status, "interview");
    assert.equal(out.plan.application.nextAction, "Attendre la suite, relancer le 6 nov.");
    assert.equal(out.plan.event.step, "tech_interview");
  });

  it("une carte dont le dossier est en préparation dépend du dossier : on le dit, on ne calcule pas à moitié", async () => {
    for (const apply_status of ["approved", "ready", "drafted", "queued", "needs_human"]) {
      const events = [
        {
          id: "e1",
          application_id: row().id,
          step: "prep_ready",
          occurred_at: "2026-10-28T08:00:00Z",
          source: "manual",
          created_at: "2026-10-28T08:00:00Z",
        },
      ];
      // Un dossier en base (son contenu n'est jamais lu : seule sa présence est filtrée).
      const client = createFakeClient({
        application_event: events,
        echeance: [],
        application: [{ id: row().id, dossier: { fields: [] } }],
      }) as never;
      const out = await planLinkFor(client, {
        userId: ctx.user.userId,
        interview,
        app: row({ apply_status, status: apply_status === "approved" ? "rejected" : "saved" }),
        owner: false,
        now: new Date("2026-10-28T09:00:00Z"),
      });
      assert.equal(out.kind, "dossier", apply_status);
    }
  });

  it("dossier en préparation mais aucun dossier en base : le calcul de l'app (« aucun dossier »)", async () => {
    const events = [
      {
        id: "e1",
        application_id: row().id,
        step: "prep_ready",
        occurred_at: "2026-10-28T08:00:00Z",
        source: "manual",
        created_at: "2026-10-28T08:00:00Z",
      },
    ];
    const client = createFakeClient({ application_event: events, echeance: [], application: [{ id: row().id, dossier: null }] }) as never;
    const out = await planLinkFor(client, {
      userId: ctx.user.userId,
      interview,
      app: row({ apply_status: "ready", status: "saved" }),
      owner: false,
      now: new Date("2026-10-28T09:00:00Z"),
    });
    assert.equal(out.kind, "plan");
  });

  it("dossier envoyé (submitted) : la règle n'en a pas besoin", async () => {
    const out = await planLinkFor(db(), {
      userId: ctx.user.userId,
      interview,
      app: row({ apply_status: "submitted" }),
      owner: false,
      now: new Date("2026-10-28T09:00:00Z"),
    });
    assert.equal(out.kind, "plan");
  });
});
