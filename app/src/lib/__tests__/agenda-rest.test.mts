/**
 * Bout en bout — les Échéances côté app, deux comptes, à travers un VRAI PostgREST.
 *
 * Ce que l'app appelle en vrai (`readEcheances`, `writeEcheance`, `deleteEcheance` des actions
 * serveur ; `enqueueBilan`, `readBilanJob`, `closeBilanJob` des routes `/api/agenda/bilan`) avec
 * le vrai client supabase-js, sous la session d'un compte : jeton signé → rôle `authenticated`
 * + RLS, comme en prod. Le worker est joué par une écriture directe en base (prouvé de son
 * côté : scraper/tests/test_agenda_extract.py).
 *
 *   cd scraper && ./tests/pg/embedded.sh up && ./tests/pg/rest.sh up     # affiche les deux variables
 *   cd ../app && KAIRO_TEST_REST_URL=… KAIRO_TEST_REST_DB_URL=… npx tsx --test src/lib/__tests__/agenda-rest.test.mts
 *
 * Sauté sans ces deux variables. Jamais la prod. Les bilans et les entreprises sont fictifs.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHmac, randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, describe, it } from "node:test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Echeance } from "../agenda/echeance.ts";

// `server-only` : marqueur du bundler de Next, neutralisé hors de lui (voir copilot-routes.test.mts).
const require = createRequire(import.meta.url);
const marker = require.resolve("server-only");
require.cache[marker] = { id: marker, filename: marker, loaded: true, exports: {} } as unknown as NodeJS.Module;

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
if (REST) {
  process.env.NEXT_PUBLIC_SUPABASE_URL = REST;
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = ANON;
}

const D = await import("../agenda/db.ts");
const Q = await import("../agenda/bilan-server.ts");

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

const echeance = (over: Partial<Echeance> = {}): Echeance => ({
  id: randomUUID(),
  kind: "interview",
  title: "Entretien Teams",
  company: "Fjord Trading",
  applicationId: null,
  timing: "at",
  precision: "time",
  dueDay: "2026-10-20",
  dueAt: "2026-10-20T11:00:00.000Z",
  durationMin: 30,
  planDay: null,
  platform: "Teams",
  language: null,
  link: null,
  note: null,
  doneAt: null,
  source: "paste",
  sourceKey: null,
  quote: "13h00–13h30 entretien Teams Fjord Trading",
  createdAt: new Date().toISOString(),
  ...over,
});

const BILAN = "Mardi 20/10 :\n- 13h00–13h30 entretien Teams Fjord Trading\nRefus : Selkie Markets";
const CLEAN = `delete from public.echeance where user_id in ('${BEN}', '${DORA}');
  delete from public.llm_job where kind = 'agenda_extract';
  delete from public.rate_limit_counter where scope = 'agenda_job'; delete from auth.users where id = '${DORA}';`;

describe("Échéances (PostgREST réel)", { skip: REST && DB ? false : "KAIRO_TEST_REST_URL / KAIRO_TEST_REST_DB_URL absents" }, () => {
  let ben: SupabaseClient;
  let dora: SupabaseClient;

  before(async () => {
    assert.match(REST!, /127\.0\.0\.1|localhost/, "passerelle locale seulement");
    assert.equal(psql("select to_regclass('kairo_test.applied') is not null"), "t", "base non créée par rest.sh");
    psql(`${CLEAN}
      update public.kairo_config set signup_open = true;
      insert into auth.users (id, email) values ('${DORA}', 'dora-agenda@example.com');
      update public.kairo_config set signup_open = false;`);
    ben = await signedIn(BEN, "proprietaire@example.com");
    dora = await signedIn(DORA, "dora-agenda@example.com");
  });
  after(() => {
    if (REST && DB) psql(CLEAN);
  });

  it("chacun écrit, relit, coche et supprime ses échéances — et ne voit jamais celles d'un autre", async () => {
    const mine = echeance();
    await D.writeEcheance(dora, mine);
    await D.writeEcheance(ben, echeance({ title: "HackerRank", kind: "test", timing: "before" }));

    const read = await D.readEcheances(dora);
    assert.deepEqual(read?.map((e) => [e.id, e.title, e.dueAt, e.source, e.quote]), [[mine.id, "Entretien Teams", "2026-10-20T11:00:00.000Z", "paste", mine.quote]]);

    await D.writeEcheance(dora, { ...mine, doneAt: "2026-10-20T12:00:00.000Z" });
    assert.equal((await D.readEcheances(dora))?.[0].doneAt !== null, true);
    // Ben ne la modifie ni ne la supprime (RLS : aucune ligne touchée, l'upsert est refusé).
    await assert.rejects(D.writeEcheance(ben, { ...mine, title: "piraté" }));
    await D.deleteEcheance(ben, mine.id);
    assert.equal(psql(`select title from public.echeance where id = '${mine.id}'`), "Entretien Teams");

    await D.deleteEcheance(dora, mine.id);
    assert.deepEqual(await D.readEcheances(dora), []);
  });

  it("le bilan part en file pour le bon backend, son compte suit la lecture puis la ferme — un autre n'en voit rien", async () => {
    const id = await Q.enqueueBilan(dora, BILAN);
    assert.equal(psql(`select backend || '|' || (payload->>'text') from public.llm_job where id = '${id}'`), `sdk|${BILAN}`);
    assert.deepEqual(await Q.readBilanJob(dora, id), { status: "waiting" });
    // Le job d'un autre compte : invisible, lu comme expiré (jamais son contenu).
    assert.deepEqual(await Q.readBilanJob(ben, id), { status: "failed", reason: "expired", retryAt: null });

    const reading = { items: [{ status: "refus", company: "Selkie Markets", quote: "Selkie Markets" }] };
    psql(`update public.llm_job set status = 'done', finished_at = now(),
            result = '${JSON.stringify({ reading, model: "claude-haiku-5-5" })}'::jsonb where id = '${id}'`);
    assert.deepEqual(await Q.readBilanJob(dora, id), { status: "done", reading });

    await Q.closeBilanJob(ben, id); // sans effet : pas son job
    assert.equal(psql(`select payload::text from public.llm_job where id = '${id}'`), `{"text": ${JSON.stringify(BILAN)}}`);
    await Q.closeBilanJob(dora, id);
    assert.equal(psql(`select status || '|' || payload::text || '|' || (result is null) from public.llm_job where id = '${id}'`), "done|{}|true");

    const owner = await Q.enqueueBilan(ben, BILAN);
    assert.equal(psql(`select backend from public.llm_job where id = '${owner}'`), "claude-cli");
  });

  it("une raison d'échec arrive à l'écran avec sa date de renouvellement", async () => {
    const id = await Q.enqueueBilan(dora, BILAN);
    psql(`update public.llm_job set status = 'failed', finished_at = now(),
            result = '{"reason": "quota", "retry_at": "2026-11-01T00:00:00+00:00"}'::jsonb where id = '${id}'`);
    assert.deepEqual(await Q.readBilanJob(dora, id), { status: "failed", reason: "quota", retryAt: "2026-11-01T00:00:00+00:00" });
  });
});
