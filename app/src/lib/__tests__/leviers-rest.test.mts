/**
 * Bout en bout — les Leviers, deux comptes, à travers un VRAI PostgREST (migration 185).
 *
 * Ce que l'app appelle en vrai (`readLeviers`, `writeLevier` — un upsert —, `deleteLevier` des
 * actions serveur) avec le vrai client supabase-js, sous la session d'un compte : jeton signé →
 * rôle `authenticated` + RLS, comme en prod. Surtout : une modification passe par l'upsert de
 * PostgREST, donc par les déclencheurs BEFORE INSERT — elle ne doit buter ni sur le plafond, ni
 * sur une candidature « sert pour » supprimée depuis.
 *
 *   cd scraper && ./tests/pg/embedded.sh up && ./tests/pg/rest.sh up     # affiche les deux variables
 *   cd ../app && KAIRO_TEST_REST_URL=… KAIRO_TEST_REST_DB_URL=… npx tsx --test src/lib/__tests__/leviers-rest.test.mts
 *
 * Sauté sans ces deux variables. Jamais la prod. Les entreprises et les textes sont fictifs.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHmac, randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Levier } from "../leviers/levier.ts";

const REST = process.env.KAIRO_TEST_REST_URL;
const DB = process.env.KAIRO_TEST_REST_DB_URL;
const SECRET = process.env.KAIRO_TEST_JWT_SECRET ?? "kairo-local-test-secret-not-a-real-key-0123456789";
const BEN = "18142fb3-2c50-439b-b672-07f75ea2f332";
const DORA = "d0aa0000-0000-4000-8000-00000000d185";

const b64 = (v: string | Buffer) => Buffer.from(v).toString("base64url");
function jwt(claims: Record<string, unknown>): string {
  const body = `${b64(JSON.stringify({ alg: "HS256", typ: "JWT" }))}.${b64(JSON.stringify(claims))}`;
  return `${body}.${createHmac("sha256", SECRET).update(body).digest("base64url")}`;
}
const ANON = jwt({ role: "anon" });

const D = await import("../leviers/db.ts");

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

const levier = (over: Partial<Levier> = {}): Levier => ({
  id: randomUUID(),
  kind: "competition",
  title: "Défi Nordlys",
  status: "doing",
  nextDay: "2026-11-12",
  nextWhat: "Fin du round 2",
  opportunityId: null,
  interviewId: null,
  link: "https://example.org/defi",
  note: null,
  forCompanies: ["Nordlys Capital"],
  forApplications: [],
  suggestion: null,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  ...over,
});

const CLEAN = `delete from public.levier where user_id in ('${BEN}', '${DORA}');
  delete from public.application where user_id = '${DORA}';
  delete from public.opportunity where dedupe_hash like 'levier-rest-%';
  delete from auth.users where id = '${DORA}';`;

describe("Leviers (PostgREST réel)", { skip: REST && DB ? false : "KAIRO_TEST_REST_URL / KAIRO_TEST_REST_DB_URL absents" }, () => {
  let ben: SupabaseClient;
  let dora: SupabaseClient;

  before(async () => {
    assert.match(REST!, /127\.0\.0\.1|localhost/, "passerelle locale seulement");
    assert.equal(psql("select to_regclass('kairo_test.applied') is not null"), "t", "base non créée par rest.sh");
    assert.equal(psql("select to_regclass('public.levier') is not null"), "t", "migration 185 absente");
    psql(`${CLEAN}
      update public.kairo_config set signup_open = true where true;
      insert into auth.users (id, email) values ('${DORA}', 'dora-leviers@example.com');
      update public.kairo_config set signup_open = false where true;`);
    ben = await signedIn(BEN, "proprietaire@example.com");
    dora = await signedIn(DORA, "dora-leviers@example.com");
  });
  after(() => {
    if (REST && DB) psql(CLEAN);
  });

  it("chacun écrit, relit, modifie et supprime ses leviers — et ne voit jamais ceux d'un autre", async () => {
    const mine = levier();
    await D.writeLevier(dora, mine);
    await D.writeLevier(ben, levier({ title: "Calcul mental", kind: "test_prep" }));

    const read = await D.readLeviers(dora);
    assert.deepEqual(
      read?.map((l) => [l.id, l.title, l.status, l.nextDay, l.nextWhat, l.forCompanies]),
      [[mine.id, "Défi Nordlys", "doing", "2026-11-12", "Fin du round 2", ["Nordlys Capital"]]],
    );

    await D.writeLevier(dora, { ...mine, status: "done", nextWhat: null });
    assert.deepEqual((await D.readLeviers(dora))?.map((l) => [l.status, l.nextWhat]), [["done", null]]);
    // Ben ne le modifie ni ne le supprime (RLS : l'upsert est refusé, la suppression ne touche rien).
    await assert.rejects(D.writeLevier(ben, { ...mine, title: "piraté" }));
    await D.deleteLevier(ben, mine.id);
    assert.equal(psql(`select title from public.levier where id = '${mine.id}'`), "Défi Nordlys");

    await D.deleteLevier(dora, mine.id);
    assert.deepEqual(await D.readLeviers(dora), []);
  });

  it("une candidature « sert pour » supprimée depuis ne bloque pas la modification suivante", async () => {
    const app = psql(`with o as (
        insert into public.opportunity (dedupe_hash, space, kind, title, company, source)
        values ('levier-rest-' || gen_random_uuid(), 'internship', 'internship', 'Stage quant', 'Nordlys Capital', 'custom:test')
        returning id)
      insert into public.application (user_id, opportunity_id, status) select '${DORA}', id, 'applied' from o returning id;`);
    const l = levier({ kind: "test_prep", forApplications: [app] });
    await D.writeLevier(dora, l);
    psql(`delete from public.application where id = '${app}';`);
    await D.writeLevier(dora, { ...l, status: "done" });
    assert.equal(psql(`select status from public.levier where id = '${l.id}'`), "done");
    await D.deleteLevier(dora, l.id);
  });

  it("au 200ᵉ levier : on modifie encore, on n'ajoute plus — et le message le dit", async () => {
    const first = levier({ title: "Projet 0" });
    await D.writeLevier(dora, first);
    psql(`insert into public.levier (user_id, kind, title)
          select '${DORA}', 'project', 'Projet ' || i from generate_series(1, 199) i;`);
    await D.writeLevier(dora, { ...first, status: "dropped" });
    assert.equal(psql(`select status from public.levier where id = '${first.id}'`), "dropped");
    await assert.rejects(D.writeLevier(dora, levier()), /200 leviers au plus/);
    psql(`delete from public.levier where user_id = '${DORA}';`);
  });

  it("une suggestion n'entre qu'une fois par compte, et le dit", async () => {
    await D.writeLevier(dora, levier({ suggestion: "kaggle", title: "Compétitions Kaggle" }));
    await assert.rejects(D.writeLevier(dora, levier({ suggestion: "kaggle", title: "Encore" })), /déjà dans tes leviers/);
    await D.writeLevier(ben, levier({ suggestion: "kaggle", title: "Compétitions Kaggle" }));
    assert.equal(psql(`select count(*) from public.levier where suggestion = 'kaggle'`), "2");
  });
});
