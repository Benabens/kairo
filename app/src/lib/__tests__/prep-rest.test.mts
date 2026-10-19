/**
 * Bout en bout — la préparation (partie privée, migration 143), deux comptes, à travers un VRAI
 * PostgREST : plan, séances, tour d'un entretien, exercices à réexpliquer, essais sur un exercice
 * inventé du catalogue — par la couche de l'app (`prep/db.ts`), sous la session de chaque compte.
 *
 *   cd scraper && ./tests/pg/embedded.sh up && ./tests/pg/rest.sh up
 *   cd ../app && KAIRO_TEST_REST_URL=… KAIRO_TEST_REST_DB_URL=… npx tsx --test src/lib/__tests__/prep-rest.test.mts
 *
 * Sauté sans ces deux variables. Jamais la prod. Données inventées.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHmac } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const REST = process.env.KAIRO_TEST_REST_URL;
const DB = process.env.KAIRO_TEST_REST_DB_URL;
const SECRET = process.env.KAIRO_TEST_JWT_SECRET ?? "kairo-local-test-secret-not-a-real-key-0123456789";
const EVA = "e7a00000-0000-4000-8000-000000000e7a";
const FRED = "f4ed0000-0000-4000-8000-00000000f4ed";

const b64 = (v: string | Buffer) => Buffer.from(v).toString("base64url");
function jwt(claims: Record<string, unknown>): string {
  const body = `${b64(JSON.stringify({ alg: "HS256", typ: "JWT" }))}.${b64(JSON.stringify(claims))}`;
  return `${body}.${createHmac("sha256", SECRET).update(body).digest("base64url")}`;
}
const ANON = jwt({ role: "anon" });

const P = await import("../prep/db.ts");

function psql(sql: string): string {
  return execFileSync("psql", [DB!, "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", "-f", "-"], { input: sql, encoding: "utf8" }).trim();
}

async function signedIn(userId: string, email: string): Promise<SupabaseClient> {
  const now = Math.floor(Date.now() / 1000);
  const access = jwt({ role: "authenticated", aud: "authenticated", sub: userId, email, iat: now - 10, exp: now + 3600 });
  const sb = createClient(REST!, ANON, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await sb.auth.setSession({ access_token: access, refresh_token: "local-test" });
  assert.equal(error, null, `session de ${email}`);
  return sb;
}

const CLEAN = `delete from auth.users where id in ('${EVA}', '${FRED}');`;

describe("Préparation (PostgREST réel)", { skip: REST && DB ? false : "KAIRO_TEST_REST_URL / KAIRO_TEST_REST_DB_URL absents" }, () => {
  let eva: SupabaseClient;
  let fred: SupabaseClient;

  before(async () => {
    assert.match(REST!, /127\.0\.0\.1|localhost/, "passerelle locale seulement");
    assert.equal(psql("select to_regclass('kairo_test.applied') is not null"), "t", "base non créée par rest.sh");
    psql(`${CLEAN}
      update public.kairo_config set signup_open = true;
      insert into auth.users (id, email) values ('${EVA}', 'eva-prep@example.com'), ('${FRED}', 'fred-prep@example.com');
      update public.kairo_config set signup_open = false;`);
    eva = await signedIn(EVA, "eva-prep@example.com");
    fred = await signedIn(FRED, "fred-prep@example.com");
  });
  after(() => {
    if (REST && DB) psql(CLEAN);
  });

  it("mon plan, mes séances, mon rappel : à moi seul", async () => {
    await P.createPlan(eva, "acme-capital", "2027-07-20", [{ text: "Deux exercices de code", perWeek: 2 }, { text: "Relire mes notes", perWeek: null }]);
    const read = await P.readPlan(eva, "acme-capital");
    assert.ok(read.available && read.value);
    const plan = read.value;
    assert.deepEqual(plan.items.map((i) => [i.text, i.perWeek]), [["Deux exercices de code", 2], ["Relire mes notes", null]]);
    const session = await P.addSession(eva, plan.items[0].id, "2026-10-20");
    assert.equal(session.doneOn, "2026-10-20");
    assert.deepEqual(await P.readReminders(eva), [{ companyKey: "acme-capital", remindOn: "2027-07-20" }]);
    // Fred ne voit rien et ne coche rien pour Eva.
    assert.deepEqual(await P.readPlan(fred, "acme-capital"), { available: true, value: null });
    assert.deepEqual(await P.readReminders(fred), []);
    await assert.rejects(P.addSession(fred, plan.items[0].id, "2026-10-20"));
    await P.deleteSession(fred, session.id); // sans effet : la RLS ne lui montre rien
    const again = await P.readPlan(eva, "acme-capital");
    assert.equal(again.available && again.value?.sessions.length, 1);
    await assert.rejects(P.createPlan(eva, "acme-capital", null, []), /Ce plan existe déjà/);
  });

  it("le tour qu'un entretien a passé, et mes exercices à réexpliquer", async () => {
    const iv = psql(`insert into public.interview (user_id, company, kind, held_on) values ('${EVA}', 'Acme Capital', 'online_test', '2026-10-01') returning id`);
    const ex = psql(`insert into public.interview_exercise (user_id, interview_id, title) values ('${EVA}', '${iv}', 'Fusionner deux carnets') returning id`);
    await P.setInterviewRound(eva, iv, "acme-capital:test-en-ligne");
    await P.setExerciseReady(eva, ex, true);
    psql(`insert into public.interview_answer (user_id, exercise_id, code) values ('${EVA}', '${ex}', 'x = 1')`);
    const work = await P.readWork(eva, [iv]);
    assert.ok(work.available);
    assert.equal(work.value.interviews[0].prepRoundKey, "acme-capital:test-en-ligne");
    assert.ok(work.value.exercises[0].readyAt);
    assert.equal(work.value.exercises[0].answers, 1);
    assert.equal(await P.readInterviewRound(fred, iv), null);
    await P.setInterviewRound(fred, iv, null); // sans effet
    assert.equal(await P.readInterviewRound(eva, iv), "acme-capital:test-en-ligne");
  });

  it("mes tests et mes essais sur un exercice inventé du catalogue", async () => {
    await P.saveInventedTests(eva, "minute-bars", "def test_a():\n    assert True\n");
    await P.saveInventedTests(eva, "minute-bars", "def test_b():\n    assert True\n");
    const attempt = await P.insertInventedAttempt(eva, "minute-bars", {
      startedAt: "2026-10-20T09:00:00.000Z", finishedAt: "2026-10-20T09:12:00.000Z", elapsedSeconds: 720, timeLimitSeconds: 1200,
      code: "x = 1", tests: "def test_b():\n    assert True\n", status: "passed", passed: 1, failed: 0, output: null,
      results: [{ name: "test_b", status: "passed", message: null }],
    });
    assert.equal(attempt.status, "passed");
    const mine = await P.readInventedPractice(eva, "minute-bars");
    assert.ok(mine.available);
    assert.deepEqual([mine.value.tests, mine.value.attempts.length], ["def test_b():\n    assert True\n", 1]);
    assert.deepEqual(await P.readInventedPractice(fred, "minute-bars"), { available: true, value: { tests: null, attempts: [] } });
  });

  it("mes exercices inventés sur le modèle des miens : à moi seul, et je m'entraîne dessus", async () => {
    const iv = psql(`insert into public.interview (user_id, company, kind, held_on) values ('${EVA}', 'Acme Capital', 'online_test', '2026-10-02') returning id`);
    const ex = psql(`insert into public.interview_exercise (user_id, interview_id, title) values ('${EVA}', '${iv}', 'Agréger des transactions') returning id`);
    const v = psql(`insert into public.practice_variant (user_id, source_exercise_id, title, difficulty, statement, rules, signature, imports, example_tests, time_limit_minutes, model)
      values ('${EVA}', '${ex}', 'Compter les séries de hausses', 'easy', 'Écris up_run(r).', '{"Une liste vide rend 0."}', 'up_run(r: list) -> int', '{}',
              'def test_a():' || chr(10) || '    assert up_run([]) == 0', 15, 'claude') returning id`);

    const mine = await P.readVariants(eva, [ex]);
    assert.ok(mine.available);
    assert.deepEqual(mine.value.map((x) => [x.id, x.sourceExerciseId, x.title, x.difficulty, x.timeLimitMinutes]), [[v, ex, "Compter les séries de hausses", "easy", 15]]);
    const one = await P.readVariant(eva, v);
    assert.ok(one.available && one.value);
    assert.deepEqual(
      [one.value.signature, one.value.rules, one.value.exampleTests, one.value.source],
      ["up_run(r: list) -> int", ["Une liste vide rend 0."], "def test_a():\n    assert up_run([]) == 0", { title: "Agréger des transactions", interviewId: iv, company: "Acme Capital" }],
    );
    // Fred : rien, ni la liste ni la fiche.
    assert.deepEqual(await P.readVariants(fred, [ex]), { available: true, value: [] });
    assert.deepEqual(await P.readVariant(fred, v), { available: true, value: null });

    // Mes tests et mes essais sur la variante, rangés sous sa clé.
    const key = P.variantKey(v);
    await P.saveInventedTests(eva, key, "def test_c():\n    assert True\n");
    const practice = await P.readInventedPractice(eva, key);
    assert.ok(practice.available);
    assert.equal(practice.value.tests, "def test_c():\n    assert True\n");
  });
});
