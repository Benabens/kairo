/**
 * Bout en bout — les routes `/api/copilot/*` devant un VRAI PostgREST et les migrations
 * 080 / 081 / 084 : le vrai client supabase-js, un jeton signé par compte (rôle `authenticated`
 * + RLS, comme en prod), les déclencheurs, les index uniques, les droits et les deux RPC.
 * Ce que la fausse base de `copilot-routes.test.mts` suppose de Postgres est éprouvé ici :
 * la garde `updated_at` de l'écriture du dossier, « un seul remplissage vivant », la file du
 * cerveau, et la mesure rejouée sous les seuls droits `select, insert`.
 *
 * Passerelle locale (jamais la prod) : même montage que `scraper/tests/pg/rest.sh`
 * (PostgREST + `rest_gateway.mjs` devant une base de répétition portant `kairo_test.applied`).
 *
 *   cd app && KAIRO_TEST_COPILOT_REST_URL=http://127.0.0.1:54380 \
 *     KAIRO_TEST_COPILOT_REST_DB_URL=postgresql://postgres@127.0.0.1:54329/kairo_rest \
 *     npx tsx --test src/lib/__tests__/copilot-rest.test.mts
 *
 * Sauté sans ces deux variables — à part de celles de `tenancy-rest.test.mts`, qui vide le
 * catalogue de sa base : les deux fichiers ne doivent pas tourner ensemble sur la même.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHmac } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, describe, it } from "node:test";
import { rawDossier, type Row } from "./copilot-fixture.mts";

const REST = process.env.KAIRO_TEST_COPILOT_REST_URL;
const DB = process.env.KAIRO_TEST_COPILOT_REST_DB_URL;
const SECRET = process.env.KAIRO_TEST_JWT_SECRET ?? "kairo-local-test-secret-not-a-real-key-0123456789";
const BEN = "18142fb3-2c50-439b-b672-07f75ea2f332";
const ALICE = "a11ce000-0000-4000-8000-00000c0b1107";

const b64 = (v: string | Buffer) => Buffer.from(v).toString("base64url");
function jwt(claims: Record<string, unknown>): string {
  const body = `${b64(JSON.stringify({ alg: "HS256", typ: "JWT" }))}.${b64(JSON.stringify(claims))}`;
  return `${body}.${createHmac("sha256", SECRET).update(body).digest("base64url")}`;
}
/** Jeton d'accès d'un compte, tel que Supabase le signe (1 h). */
function accessToken(userId: string, email: string): string {
  const now = Math.floor(Date.now() / 1000);
  return jwt({ role: "authenticated", aud: "authenticated", sub: userId, email, iat: now - 10, exp: now + 3600 });
}

// `server-only` : marqueur du bundler de Next, neutralisé hors de lui (voir copilot-routes.test.mts).
const require = createRequire(import.meta.url);
const marker = require.resolve("server-only");
require.cache[marker] = { id: marker, filename: marker, loaded: true, exports: {} } as unknown as NodeJS.Module;

// Les routes lisent la configuration Supabase à chaque appel : la pointer sur la passerelle.
if (REST) {
  process.env.NEXT_PUBLIC_SUPABASE_URL = REST;
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = jwt({ role: "anon" });
  process.env.KAIRO_SIGNUP_OPEN = "1";
}
const R = {
  batches: await import("../../app/api/copilot/batches/route"),
  runs: await import("../../app/api/copilot/runs/route"),
  run: await import("../../app/api/copilot/runs/[id]/route"),
  survey: await import("../../app/api/copilot/runs/[id]/survey/route"),
  fields: await import("../../app/api/copilot/runs/[id]/fields/route"),
  field: await import("../../app/api/copilot/runs/[id]/fields/[key]/route"),
  review: await import("../../app/api/copilot/runs/[id]/fields/[key]/review/route"),
  submitted: await import("../../app/api/copilot/runs/[id]/submitted/route"),
  abandon: await import("../../app/api/copilot/runs/[id]/abandon/route"),
};

function psql(sql: string): string {
  return execFileSync("psql", [DB!, "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", "-f", "-"], { input: sql, encoding: "utf8" }).trim();
}

type Handler = (request: Request, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>;
const TOKENS = { ben: "", alice: "" };

async function call(handler: unknown, method: string, path: string, opts: { as?: "ben" | "alice"; body?: unknown; params?: Record<string, string> } = {}): Promise<[number, Row]> {
  const headers = new Headers({ authorization: `Bearer ${TOKENS[opts.as ?? "ben"]}` });
  if (opts.body !== undefined) headers.set("content-type", "application/json");
  const request = new Request(`https://kairocareer.app/api/copilot${path}`, { method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) });
  const res = await (handler as Handler)(request, { params: Promise.resolve(opts.params ?? {}) });
  return [res.status, (await res.json()) as Row];
}

const CLEAN = `delete from public.application where opportunity_id in (select id from public.opportunity where dedupe_hash like 'copilot-rest:%');
  delete from public.copilot_batch where label = 'copilot-rest';
  delete from public.opportunity where dedupe_hash like 'copilot-rest:%';
  delete from auth.users where id = '${ALICE}';`;

describe("routes du copilote devant un vrai PostgREST", { skip: REST && DB ? false : "KAIRO_TEST_COPILOT_REST_URL / KAIRO_TEST_COPILOT_REST_DB_URL absents" }, () => {
  const app = { ben: "", benOther: "", alice: "" };
  let runId = "";
  const dossierOf = (id: string): Row => JSON.parse(psql(`select dossier from public.application where id = '${id}'`));
  const one = (sql: string): string => psql(sql);

  before(async () => {
    assert.match(REST!, /127\.0\.0\.1|localhost/, "passerelle locale seulement");
    assert.equal(psql("select to_regclass('kairo_test.applied') is not null"), "t", "base de répétition attendue");
    assert.equal(psql("select to_regclass('public.copilot_field_outcome') is not null"), "t", "migrations 080 / 081 / 084 attendues");
    TOKENS.ben = accessToken(BEN, "abensur.benjamin@gmail.com");
    TOKENS.alice = accessToken(ALICE, "alice-copilote@example.com");
    const dossier = JSON.stringify(rawDossier()).replaceAll("'", "''");
    const ids = psql(`${CLEAN}
      update public.kairo_config set signup_open = true;
      insert into auth.users (id, email) values ('${ALICE}', 'alice-copilote@example.com');
      update public.kairo_config set signup_open = false;
      with o as (
        insert into public.opportunity (dedupe_hash, title, company, location, source, url, space, kind, owner_only, added_by) values
          ('copilot-rest:1', 'Software Engineering Intern', 'Pinterest', 'Zurich', 'ats:greenhouse:pinterest', 'https://www.pinterestcareers.com/jobs/7001', 'internship', 'internship', false, null),
          ('copilot-rest:2', 'Quant Intern', 'Optiver', 'Amsterdam', 'linkedin', 'https://www.linkedin.com/jobs/view/42', 'internship', 'internship', false, null)
        returning id, dedupe_hash),
      a as (
        insert into public.application (user_id, opportunity_id, status, apply_status, dossier)
        select u.id, o.id, 'saved', case when o.dedupe_hash = 'copilot-rest:1' then 'drafted' end, case when o.dedupe_hash = 'copilot-rest:1' then '${dossier}'::jsonb end
        from o join (values ('${BEN}'::uuid), ('${ALICE}'::uuid)) u(id) on u.id = '${BEN}' or o.dedupe_hash = 'copilot-rest:1'
        returning id, user_id, opportunity_id)
      select string_agg(a.id::text, ',' order by a.user_id, o.dedupe_hash) from a join o on o.id = a.opportunity_id`).split(",");
    [app.ben, app.benOther, app.alice] = ids;
    psql("notify pgrst, 'reload schema';");
    await new Promise((r) => setTimeout(r, 400));
  });

  after(() => {
    if (REST && DB) psql(CLEAN);
  });

  it("un jeton mal signé n'entre pas", async () => {
    const forged = `${TOKENS.ben.split(".").slice(0, 2).join(".")}.signature-inventee`;
    const res = await R.runs.GET(new Request("https://kairocareer.app/api/copilot/runs?live=1", { headers: { authorization: `Bearer ${forged}` } }));
    assert.equal(res.status, 401);
  });

  it("POST /batches : lot créé sous le compte du jeton ; la candidature d'Alice n'existe pas pour Ben", async () => {
    assert.equal((await call(R.batches.POST, "POST", "/batches", { body: { application_ids: [app.ben, app.alice], label: "copilot-rest" } }))[0], 404);
    assert.equal(one("select count(*) from public.copilot_batch where label = 'copilot-rest'"), "0");
    const [status, body] = await call(R.batches.POST, "POST", "/batches", { body: { application_ids: [app.ben, app.benOther], label: "copilot-rest" } });
    assert.equal(status, 201);
    const runs = body.runs as Row[];
    runId = String(runs[0].id);
    assert.deepEqual(runs.map((r) => [r.applicationId, r.position, r.state, r.openUrl]), [
      [app.ben, 0, "queued", "https://job-boards.greenhouse.io/pinterest/jobs/7001"], // l'adresse du formulaire, lue dans le dossier
      [app.benOther, 1, "queued", "https://www.linkedin.com/jobs/view/42"], //             sans dossier : l'annonce, lue par la vue du compte
    ]);
    assert.deepEqual(runs[1].job, { title: "Quant Intern", company: "Optiver", location: "Amsterdam" });
    assert.equal(one(`select user_id from public.copilot_run where id = '${runId}'`), BEN);
  });

  it("POST /batches : un seul remplissage vivant par candidature — 409, et le lot commencé ne reste pas", async () => {
    const [status, body] = await call(R.batches.POST, "POST", "/batches", { body: { application_ids: [app.ben], label: "copilot-rest" } });
    assert.deepEqual([status, (body.error as Row).code], [409, "already_running"]);
    assert.equal(one("select count(*) from public.copilot_batch where label = 'copilot-rest'"), "1");
  });

  it("GET /runs/:id et GET /runs?live=1 : Ben voit son remplissage, Alice ne le voit pas", async () => {
    const [status, view] = await call(R.run.GET, "GET", `/runs/${runId}`, { params: { id: runId } });
    assert.equal(status, 200);
    assert.deepEqual([(view.fields as Row[]).length, (view.run as Row).counts, view.brain], [11, { fields: 11, sure: 4, check: 2, you: 5, unreviewed: 2, optional: 0 }, "idle"]);
    assert.equal(view.version, JSON.parse(one(`select to_json(updated_at) from public.application where id = '${app.ben}'`)));
    assert.equal((await call(R.run.GET, "GET", `/runs/${runId}`, { params: { id: runId }, as: "alice" }))[0], 404);
    assert.deepEqual(((await call(R.runs.GET, "GET", "/runs?live=1", { as: "alice" }))[1].runs as Row[]).length, 0);
    assert.deepEqual(((await call(R.runs.GET, "GET", "/runs?live=1"))[1].runs as Row[]).map((r) => r.applicationId).sort(), [app.ben, app.benOther].sort());
  });

  it("PATCH : état et signe de vie gardés ; les écritures entrent dans le dossier par la garde `updated_at`", async () => {
    const [status, body] = await call(R.run.PATCH, "PATCH", `/runs/${runId}`, {
      params: { id: runId },
      body: { state: "filling", provider: "greenhouse", formUrl: "https://job-boards.greenhouse.io/pinterest/jobs/7001", writes: { q_phone: { write: "ok" } } },
    });
    assert.equal(status, 200);
    assert.deepEqual((body.run as Row).counts, { fields: 11, sure: 5, check: 2, you: 4, unreviewed: 2, optional: 0 });
    const runner = dossierOf(app.ben).runner as { mode: string; problems: number; fields: Record<string, Row> };
    assert.deepEqual([runner.fields.q_phone, runner.mode, runner.problems], [{ status: "filled", write: "ok" }, "dry-run", 1]);
    assert.equal(one(`select state || '/' || provider || '/' || (heartbeat_at is not null) || '/' || (counts->>'sure') from public.copilot_run where id = '${runId}'`), "filling/greenhouse/true/5");
    // « Envoyée » ne se pose pas par cette route, et la base le refuserait aussi.
    assert.equal((await call(R.run.PATCH, "PATCH", `/runs/${runId}`, { params: { id: runId }, body: { state: "submitted" } }))[0], 400);
    assert.equal((await call(R.run.PATCH, "PATCH", `/runs/${runId}`, { params: { id: runId }, body: { state: "reading" }, as: "alice" }))[0], 404);
  });

  it("POST /survey : la structure du relevé est gardée, UNE tâche est déposée pour le propriétaire ; une seconde étape répond 202 pareil", async () => {
    const survey = {
      provider: "greenhouse", step: { index: 0, count: 1, title: null },
      questions: [{ key: "question_1", label: "School", help: "", type: "multi_value_single_select", widget: "react_select", options: ["EPFL", { label: "ETH Zurich", value: "secret" }], optionsState: "complete", required: true, visible: true, group: null, dependsOn: null, prefilled: false, from: ["dom"], value: "EPFL" }],
    };
    const [status, body] = await call(R.survey.POST, "POST", `/runs/${runId}/survey`, { params: { id: runId }, body: { step: 0, survey } });
    assert.deepEqual([status, body.brain], [202, "pending"]);
    const stored = one(`select survey::text from public.copilot_run where id = '${runId}'`);
    assert.doesNotMatch(stored, /secret|"value"/);
    assert.deepEqual(JSON.parse(stored).questions[0].options, ["EPFL", "ETH Zurich"]);
    assert.equal(one(`select string_agg(kind || '/' || backend || '/' || status || '/' || (input->>'step'), ',') from public.copilot_task where run_id = '${runId}'`), "resolve/claude-cli/queued/0");
    assert.equal(one(`select state from public.copilot_run where id = '${runId}'`), "resolving");
    assert.equal((await call(R.survey.POST, "POST", `/runs/${runId}/survey`, { params: { id: runId }, body: { step: 0, survey } }))[0], 202);
    assert.equal(one(`select count(*) from public.copilot_task where run_id = '${runId}'`), "1");
    const [, fields] = await call(R.fields.GET, "GET", `/runs/${runId}/fields`, { params: { id: runId } });
    assert.deepEqual([fields.brain, (fields.fields as Row[]).length], ["pending", 11]);
    const [, unchanged] = await call(R.fields.GET, "GET", `/runs/${runId}/fields?after=${encodeURIComponent(String(fields.version))}`, { params: { id: runId } });
    assert.deepEqual([unchanged.version, unchanged.fields], [fields.version, []]);
  });

  it("PUT et review : correction et « ok » écrits dans le dossier, les non relus baissent, le statut de préparation suit", async () => {
    const [okStatus, ok] = await call(R.review.POST, "POST", `/runs/${runId}/fields/q_why/review`, { params: { id: runId, key: "q_why" } });
    assert.deepEqual([okStatus, (ok.counts as Row).unreviewed], [200, 1]);
    const [status, body] = await call(R.field.PUT, "PUT", `/runs/${runId}/fields/q_school`, { params: { id: runId, key: "q_school" }, body: { value: "ETH Zurich", where: "page" } });
    assert.deepEqual([status, (body.counts as Row).unreviewed, (body.field as Row).state], [200, 0, "sure"]);
    const d = dossierOf(app.ben) as { hash: string; fields: Row[]; runner: { fields: Record<string, Row> } };
    const school = d.fields.find((f) => f.key === "q_school")!;
    assert.deepEqual([school.value, school.edited, typeof school.reviewed_at, d.runner.fields.q_school.corrected_in], ["ETH Zurich", true, "string", "page"]);
    assert.equal(typeof d.fields.find((f) => f.key === "q_why")!.reviewed_at, "string");
    assert.equal(d.hash, "0071f1464c15603921ee1ec0"); // référence Python (planner.dossier_hash)
    assert.equal(one(`select apply_status || '/' || (approved_at is null) from public.application where id = '${app.ben}'`), "drafted/true");
    assert.equal(one(`select counts->>'unreviewed' from public.copilot_run where id = '${runId}'`), "0");
    // Alice ne peut ni corriger ni relire un champ du remplissage de Ben.
    assert.equal((await call(R.field.PUT, "PUT", `/runs/${runId}/fields/q_school`, { params: { id: runId, key: "q_school" }, body: { value: "EPFL", where: "panel" }, as: "alice" }))[0], 404);
  });

  it("POST /submitted : candidature, parcours et mesure ensemble ; rejoué, ni doublon ni erreur", async () => {
    const outcomes = [
      { key: "first_name", written: true, verified: true, finalSame: true, finalEmpty: false, correctedIn: null },
      { key: "q_school", written: true, verified: true, finalSame: false, finalEmpty: false, correctedIn: "page" },
      { key: "q_hear", written: false, verified: null, finalSame: null, finalEmpty: true, correctedIn: null },
    ];
    const confirmation = { url: "https://job-boards.greenhouse.io/pinterest/jobs/7001/confirmation", text: "Thank you for applying." };
    // Pas encore à l'envoi (« resolving ») : la base refuse, rien ne bouge.
    assert.equal((await call(R.submitted.POST, "POST", `/runs/${runId}/submitted`, { params: { id: runId }, body: { outcomes, confirmation } }))[0], 409);
    assert.equal((await call(R.run.PATCH, "PATCH", `/runs/${runId}`, { params: { id: runId }, body: { state: "unconfirmed" } }))[0], 200);
    for (const attempt of [1, 2]) {
      const [status, body] = await call(R.submitted.POST, "POST", `/runs/${runId}/submitted`, { params: { id: runId }, body: { outcomes, confirmation } });
      assert.deepEqual([status, (body.run as Row).state], [200, "submitted"], `appel ${attempt}`);
    }
    assert.equal(one(`select status || '/' || apply_status || '/' || current_step from public.application where id = '${app.ben}'`), "applied/submitted/sent");
    assert.equal(one(`select count(*) || '/' || min(source) || '/' || min(note) from public.application_event where application_id = '${app.ben}' and step = 'sent'`), "1/copilot/Thank you for applying.");
    assert.equal(
      one(`select string_agg(field_key || ':' || source || ':' || coalesce(confidence, '-') || ':' || coalesce(reviewed::text, 'null') || ':' || coalesce(corrected_in, '-'), ' ' order by field_key) from public.copilot_field_outcome where run_id = '${runId}'`),
      "first_name:profile:high:null:- q_hear:none:low:false:- q_school:none:medium:true:page",
    );
    // La vue de mesure lit ces lignes : 2 champs partis non vides, 1 juste du premier coup, 1 corrigé, 0 parti sans relecture.
    assert.equal(
      one(`begin; set local role authenticated; select set_config('request.jwt.claims', '{"sub":"${BEN}","role":"authenticated"}', true);
           select sum(sent_fields) || '/' || sum(right_first_time) || '/' || sum(corrected) || '/' || sum(sent_unreviewed) from public.copilot_first_try; commit;`).split("\n").pop(),
      "2/1/1/0",
    );
    // Terminé : plus de mise à jour ; la candidature est libre pour un nouveau remplissage.
    assert.equal((await call(R.run.PATCH, "PATCH", `/runs/${runId}`, { params: { id: runId }, body: {} }))[0], 409);
  });

  it("POST /abandon : terminal, et le remplissage sort de la liste des vivants", async () => {
    const other = one(`select id from public.copilot_run where application_id = '${app.benOther}'`);
    const [status, body] = await call(R.abandon.POST, "POST", `/runs/${other}/abandon`, { params: { id: other } });
    assert.deepEqual([status, (body.run as Row).state], [200, "abandoned"]);
    assert.equal((await call(R.abandon.POST, "POST", `/runs/${other}/abandon`, { params: { id: other }, as: "alice" }))[0], 404);
    assert.deepEqual((await call(R.runs.GET, "GET", "/runs?live=1"))[1].runs, []);
    assert.equal((await call(R.batches.POST, "POST", "/batches", { body: { application_ids: [app.benOther], label: "copilot-rest" } }))[0], 201);
  });
});
