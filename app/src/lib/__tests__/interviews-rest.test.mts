/**
 * Bout en bout — les Entretiens, deux comptes, à travers un VRAI PostgREST : l'import d'une base
 * locale (`writePlan`) et la couche de données de l'app (`interviews/db.ts`), sous la session
 * d'un compte (jeton signé → rôle `authenticated` + RLS, comme en prod). Le stockage des images
 * est la seule frontière simulée (un enregistreur) : ses règles sont prouvées en SQL
 * (scraper/tests/test_interviews_db.py).
 *
 *   cd scraper && ./tests/pg/embedded.sh up && ./tests/pg/rest.sh up     # affiche les deux variables
 *   cd ../app && KAIRO_TEST_REST_URL=… KAIRO_TEST_REST_DB_URL=… npx tsx --test src/lib/__tests__/interviews-rest.test.mts
 *
 * Sauté sans ces deux variables. Jamais la prod. Les entretiens sont INVENTÉS.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHmac } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { CODE_FILES, exported } from "./interviews-fixture.mts";

const REST = process.env.KAIRO_TEST_REST_URL;
const DB = process.env.KAIRO_TEST_REST_DB_URL;
const SECRET = process.env.KAIRO_TEST_JWT_SECRET ?? "kairo-local-test-secret-not-a-real-key-0123456789";
const BEN = "18142fb3-2c50-439b-b672-07f75ea2f332";
const DORA = "d0aa0000-0000-4000-8000-0000000d0aa0";

const b64 = (v: string | Buffer) => Buffer.from(v).toString("base64url");
function jwt(claims: Record<string, unknown>): string {
  const body = `${b64(JSON.stringify({ alg: "HS256", typ: "JWT" }))}.${b64(JSON.stringify(claims))}`;
  return `${body}.${createHmac("sha256", SECRET).update(body).digest("base64url")}`;
}
const ANON = jwt({ role: "anon" });

const { planImport } = await import("../interviews/import.ts");
const { writePlan } = await import("../interviews/import-write.ts");
const D = await import("../interviews/db.ts");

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

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);

/** Le dossier importé : deux images valides. */
const folder = (missing: string[] = []) => ({
  read: async (path: string) => (missing.includes(path) ? null : path.endsWith(".png") ? PNG : JPEG),
});

/** Le bucket, enregistré : un objet déjà déposé répond « exists ». */
function bucket(fail = false) {
  const objects = new Map<string, number>();
  return {
    objects,
    upload: async (path: string, bytes: Uint8Array) => {
      if (fail) return "failed" as const;
      if (objects.has(path)) return "exists" as const;
      objects.set(path, bytes.length);
      return "ok" as const;
    },
  };
}

function plan() {
  const res = planImport(exported(), CODE_FILES);
  if (!res.ok) throw new Error(res.error);
  return res.plan;
}

const CLEAN = `delete from public.interview where user_id in ('${BEN}', '${DORA}');
  delete from public.company_process where user_id in ('${BEN}', '${DORA}');
  delete from auth.users where id = '${DORA}';`;

describe("Entretiens (PostgREST réel)", { skip: REST && DB ? false : "KAIRO_TEST_REST_URL / KAIRO_TEST_REST_DB_URL absents" }, () => {
  let ben: SupabaseClient;
  let dora: SupabaseClient;

  before(async () => {
    assert.match(REST!, /127\.0\.0\.1|localhost/, "passerelle locale seulement");
    assert.equal(psql("select to_regclass('kairo_test.applied') is not null"), "t", "base non créée par rest.sh");
    psql(`${CLEAN}
      update public.kairo_config set signup_open = true;
      insert into auth.users (id, email) values ('${DORA}', 'dora-entretiens@example.com');
      update public.kairo_config set signup_open = false;`);
    ben = await signedIn(BEN, "proprietaire@example.com");
    dora = await signedIn(DORA, "dora-entretiens@example.com");
  });
  after(() => {
    if (REST && DB) psql(CLEAN);
  });

  it("l'import écrit l'entretien dans le compte ; rejoué, il ne double rien et ne remplace rien", async () => {
    const store = bucket();
    const first = await writePlan(dora, DORA, plan(), folder(), store, { markProcess: true });
    assert.deepEqual(
      { ...first, interviewId: "…", warnings: [] },
      { interviewId: "…", exercises: 2, answers: 3, resources: 1, captures: { uploaded: 2, already: 0, skipped: 0 }, process: "added", warnings: [] },
    );
    // Les écarts du plan, et l'empreinte de la base qui ne correspond pas à l'image envoyée.
    assert.deepEqual(first.warnings, [
      ...plan().warnings,
      "Capture images/01-merge-books-01.jpg : empreinte différente de celle de la base (envoyée quand même).",
    ]);
    assert.deepEqual([...store.objects.keys()].map((p) => p.split("/").slice(0, 2).join("/")), [`${DORA}/${first.interviewId}`, `${DORA}/${first.interviewId}`]);

    // Une modification faite dans Kairo survit à un nouvel import.
    psql(`update public.interview set outcome = 'passed' where id = '${first.interviewId}'`);
    const again = await writePlan(dora, DORA, plan(), folder(), store, { markProcess: true });
    assert.equal(again.interviewId, first.interviewId);
    assert.deepEqual(again.captures, { uploaded: 0, already: 2, skipped: 0 });
    assert.equal(again.process, "already");
    assert.equal(
      psql(`select (select count(*) from public.interview where user_id = '${DORA}') || '|' ||
                   (select count(*) from public.interview_exercise where user_id = '${DORA}') || '|' ||
                   (select count(*) from public.interview_answer where user_id = '${DORA}') || '|' ||
                   (select count(*) from public.interview_file where user_id = '${DORA}') || '|' ||
                   (select count(*) from public.interview_resource where user_id = '${DORA}') || '|' ||
                   (select outcome from public.interview where id = '${first.interviewId}')`),
      "1|2|3|2|1|passed",
    );

    // La fiche se relit par la couche de l'app ; un autre compte n'en voit rien.
    const record = await D.readInterview(dora, first.interviewId);
    assert.ok(record.available && record.value);
    assert.deepEqual(record.value.exercises.map((e) => e.title), ["Merge Books", "Quote A Spread"]);
    assert.equal(record.value.captures[0].path.startsWith(`${DORA}/${first.interviewId}/`), true);
    const bens = await D.readInterviews(ben);
    assert.deepEqual(bens, { available: true, value: [] });
    assert.deepEqual(await D.readInterview(ben, first.interviewId), { available: true, value: null });
  });

  it("une image absente ou un dépôt refusé sont écartés avec leur raison, sans ligne orpheline", async () => {
    psql(CLEAN.split("\n")[0]);
    const missing = await writePlan(dora, DORA, plan(), folder(["images/02-spread-01.png"]), bucket(), { markProcess: false });
    assert.deepEqual(missing.captures, { uploaded: 1, already: 0, skipped: 1 });
    assert.equal(missing.process, "skipped");
    assert.ok(missing.warnings.some((w) => w.includes("images/02-spread-01.png")), missing.warnings.join("\n"));

    psql(CLEAN.split("\n")[0]);
    const refused = await writePlan(dora, DORA, plan(), folder(), bucket(true), { markProcess: false });
    assert.deepEqual(refused.captures, { uploaded: 0, already: 0, skipped: 2 });
    assert.equal(psql(`select count(*) from public.interview_file where user_id = '${DORA}'`), "0");
  });

  it("dans l'app : un entretien se rattache à sa propre candidature, jamais à celle d'un autre compte", async () => {
    const opp = psql(`insert into public.opportunity (dedupe_hash, space, kind, title, company, source)
      values ('t-iv-' || gen_random_uuid(), 'internship', 'internship', 'Quant Intern', 'Acme Capital', 'custom:test') returning id`);
    const bensApp = psql(`insert into public.application (opportunity_id, user_id, status) values ('${opp}', '${BEN}', 'applied') returning id`);
    const fields = { company: "Acme Capital", role: null, title: null, kind: "technical" as const, heldOn: "2026-03-09",
      platform: null, language: "Python", durationMinutes: 45, outcome: "pending" as const, notes: null };
    const mine = await D.insertInterview(ben, fields, bensApp);
    assert.equal(mine.applicationId, bensApp);
    await assert.rejects(D.insertInterview(dora, fields, bensApp), /Cette candidature n'existe plus/);
    psql(`delete from public.interview where id = '${mine.id}'; delete from public.application where id = '${bensApp}';
          delete from public.opportunity where id = '${opp}';`);
  });
});
