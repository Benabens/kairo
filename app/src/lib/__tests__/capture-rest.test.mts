/**
 * Bout en bout — la Capture en file côté app, deux comptes, à travers un VRAI PostgREST.
 *
 * Les fonctions que les routes `/api/reseau/extract` appellent (`enqueueCaptureJob`,
 * `readCaptureJob`, `closeCaptureJob`, puis `captureJobView`) avec le vrai client supabase-js,
 * sous la session d'un compte : jeton signé → rôle `authenticated` + RLS, comme en prod.
 * Le worker, lui, est joué par une écriture directe en base (il est prouvé de son côté :
 * scraper/tests/test_capture_rest.py).
 *
 *   cd scraper && ./tests/pg/embedded.sh up && ./tests/pg/rest.sh up     # affiche les deux variables
 *   cd ../app && KAIRO_TEST_REST_URL=… KAIRO_TEST_REST_DB_URL=… npx tsx --test src/lib/__tests__/capture-rest.test.mts
 *
 * Sauté sans ces deux variables. Jamais la prod : passerelle locale et base `kairo_rest`
 * seulement. À lancer SEUL (pas en même temps que tenancy-rest.test.mts, qui vide `llm_job`).
 * Les notes sont fictives.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHmac } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, describe, it } from "node:test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

// `server-only` : marqueur du bundler de Next, neutralisé hors de lui (voir copilot-routes.test.mts).
const require = createRequire(import.meta.url);
const marker = require.resolve("server-only");
require.cache[marker] = { id: marker, filename: marker, loaded: true, exports: {} } as unknown as NodeJS.Module;

const REST = process.env.KAIRO_TEST_REST_URL;
const DB = process.env.KAIRO_TEST_REST_DB_URL;
const SECRET = process.env.KAIRO_TEST_JWT_SECRET ?? "kairo-local-test-secret-not-a-real-key-0123456789";
const BEN = "18142fb3-2c50-439b-b672-07f75ea2f332";
const CAROLE = "ca401e00-0000-4000-8000-00000ca401e0";

const b64 = (v: string | Buffer) => Buffer.from(v).toString("base64url");
function jwt(claims: Record<string, unknown>): string {
  const body = `${b64(JSON.stringify({ alg: "HS256", typ: "JWT" }))}.${b64(JSON.stringify(claims))}`;
  return `${body}.${createHmac("sha256", SECRET).update(body).digest("base64url")}`;
}
const ANON = jwt({ role: "anon" });
if (REST) {
  process.env.NEXT_PUBLIC_SUPABASE_URL = REST;
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = ANON;
}

const K = await import("../reseau/capture");
const R = await import("../reseau/capture-read");
const S = await import("../reseau/capture-server");
const SRV = await import("../reseau/server");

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

const NOTE = "lina moreau, a nordlys, très pote de camille ma sœur, edhec";
const CONTEXT = K.promptContext([], "mardi 13 octobre 2026", "2026-10-13");
const ANSWER = {
  first_name: "Lina", last_name: "Moreau", email: "lina@nordlys.example", summary_clean: "Lina Moreau, chez Nordlys.",
  organizations: [{ name: "Nordlys", kind: "entreprise", relation: "current", quote: "lina moreau, a nordlys" }],
};
const NETWORK = { contacts: [], organizations: [] };
// Supprimer le compte emporte ses contacts, ses organisations et ses liens (clés étrangères en cascade).
const CLEAN = `delete from public.llm_job where kind = 'capture_extract';
  delete from public.rate_limit_counter where scope = 'capture_job'; delete from auth.users where id = '${CAROLE}';`;

describe("Capture en file (PostgREST réel)", { skip: REST && DB ? false : "KAIRO_TEST_REST_URL / KAIRO_TEST_REST_DB_URL absents" }, () => {
  let ben: SupabaseClient;
  let carole: SupabaseClient;

  before(async () => {
    assert.match(REST!, /127\.0\.0\.1|localhost/, "passerelle locale seulement");
    assert.equal(psql("select to_regclass('kairo_test.applied') is not null"), "t", "base non créée par rest.sh");
    psql(`${CLEAN}
      update public.kairo_config set signup_open = true;
      insert into auth.users (id, email) values ('${CAROLE}', 'carole-capture@example.com');
      update public.kairo_config set signup_open = false;`);
    ben = await signedIn(BEN, "proprietaire@example.com"); // la base reconnaît le propriétaire à son identifiant
    carole = await signedIn(CAROLE, "carole-capture@example.com");
  });
  after(() => {
    if (REST && DB) psql(CLEAN);
  });

  it("la note part en file, son compte suit le job, reçoit la fiche et le ferme — un autre compte n'en voit rien", async () => {
    const id = await S.enqueueCaptureJob(carole, NOTE, CONTEXT);
    assert.match(id, /^[0-9a-f-]{36}$/);
    assert.equal(psql(`select backend || '|' || (payload->>'note') from public.llm_job where id = '${id}'`), `sdk|${NOTE}`);

    assert.deepEqual(R.captureJobView(await S.readCaptureJob(carole, id), NETWORK), { state: "pending" });
    assert.equal(await S.readCaptureJob(ben, id), null);

    // Le worker rend sa lecture.
    psql(`update public.llm_job set status = 'done', finished_at = now(),
            result = '${JSON.stringify({ extraction: ANSWER, model: "claude-haiku-5-5" }).replace(/'/g, "''")}'::jsonb where id = '${id}'`);
    const view = R.captureJobView(await S.readCaptureJob(carole, id), NETWORK);
    assert.ok(view.state === "done");
    assert.deepEqual([view.draft.firstName, view.draft.lastName, view.draft.email], ["Lina", "Moreau", ""]);
    assert.deepEqual(view.draft.changes.map((c) => c.type === "add" && [c.name, c.relation]), [["Nordlys", "current"]]);

    await S.closeCaptureJob(carole, id);
    assert.equal(psql(`select status || '|' || payload::text || '|' || (result is null) from public.llm_job where id = '${id}'`), "done|{}|true");
    // Un écran qui redemanderait après coup apprend l'échec : rien n'est rebâti d'une ligne vidée.
    assert.equal(R.captureJobView(await S.readCaptureJob(carole, id), NETWORK).state, "failed");
  });

  it("le propriétaire est servi par son abonnement, un autre compte ne ferme pas son job", async () => {
    const id = await S.enqueueCaptureJob(ben, NOTE, CONTEXT);
    assert.equal(psql(`select backend from public.llm_job where id = '${id}'`), "claude-cli");
    await S.closeCaptureJob(carole, id);
    assert.equal(psql(`select status from public.llm_job where id = '${id}'`), "queued");
    await S.closeCaptureJob(ben, id);
    assert.equal(psql(`select status || '|' || payload::text from public.llm_job where id = '${id}'`), "failed|{}");
  });

  it("un lien que la note ne dit pas s'enregistre « à préciser » et se relit tel quel, jamais « y travaille »", async () => {
    // Ce que fait `saveCapture` (insertLink) depuis la migration 117, puis ce que lit la fiche.
    const reseau = SRV.reseauSchema(carole);
    const person = await reseau.from("person").insert({ slug: "lina-moreau-rest", first_name: "Lina", last_name: "Moreau" }).select("id").single();
    const org = await reseau.from("organization").insert({ name: "NLC (test REST)" }).select("id").single();
    assert.equal(person.error ?? org.error, null);
    const link = await reseau
      .from("person_organization")
      .insert({ person_id: person.data!.id, org_id: org.data!.id, relation_kind: null, evidence: null })
      .select("id, relation_kind")
      .single();
    assert.equal(link.error, null);
    assert.equal(link.data!.relation_kind, null, "vide en base : pas le défaut « current »");

    const read = await reseau.from("person").select(SRV.PERSON_SELECT).eq("id", person.data!.id).single();
    const contact = SRV.toContact(read.data as unknown as import("../reseau/server").PersonRow);
    assert.deepEqual(contact.affiliations.map((a) => [a.orgName, a.relation]), [["NLC (test REST)", null]]);
    // Un autre compte n'en voit rien.
    const other = await SRV.reseauSchema(ben).from("person_organization").select("id").eq("id", link.data!.id);
    assert.deepEqual(other.data, []);
  });

  it("une note que la base refuse lève une erreur : la route rend alors la fiche à compléter à la main", async () => {
    await assert.rejects(S.enqueueCaptureJob(carole, "x".repeat(6001), CONTEXT), /note vide ou trop longue/);
    await assert.rejects(S.enqueueCaptureJob(createClient(REST!, ANON), NOTE, CONTEXT));
  });
});
