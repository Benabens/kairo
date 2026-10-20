/**
 * Bout en bout — Réseau › Chemins, deux comptes, à travers un VRAI PostgREST (migrations 145-148).
 *
 * Ce que l'app fait pour de vrai, sous la session d'un compte (jeton signé → rôle
 * `authenticated` + RLS) : le carnet importé par `reseau_carnet_import` (comme
 * `importCarnetChunk`), la lecture de `readPathInput` (comme `findCompanyPaths`), puis la
 * recherche pure. Le cas du bug #31 de Ben : l'organisation « QRT » du Réseau, l'entreprise
 * « Qube Research & Technologies » du catalogue, reliées par UN alias explicite.
 *
 *   cd scraper && ./tests/pg/embedded.sh up && ./tests/pg/rest.sh up     # affiche les deux variables
 *   cd ../app && KAIRO_TEST_REST_URL=… KAIRO_TEST_REST_DB_URL=… npx tsx --test src/lib/__tests__/reseau-chemins-rest.test.mts
 *
 * Sauté sans ces deux variables. Jamais la prod : passerelle locale et base `kairo_rest`.
 * Les personnes sont fictives.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHmac, randomUUID } from "node:crypto";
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
const CAROLE = "ca401e00-0000-4000-8000-00000c4e3145";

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

const S = await import("../reseau/paths-server");
const P = await import("../reseau/paths");
const I = await import("../reseau/carnet-import");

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

async function one<T>(q: PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T> {
  const r = await q;
  assert.equal(r.error, null, r.error?.message);
  return r.data as T;
}

const LINKEDIN = [
  "Notes:",
  '"When exporting your connection data, you may notice that some of the email addresses are missing."',
  "",
  "First Name,Last Name,URL,Email Address,Company,Position,Connected On",
  "Nora,Kahn,https://www.linkedin.com/in/nora-kahn,,QRT,Quant Researcher,14 Feb 2025",
  "Yann,Le Goff,https://www.linkedin.com/in/yannlegoff,,Optiver,Trader,02 Sep 2024",
].join("\n");

// Les deux comptes du test seulement (la base est partagée avec les autres tests de bout en bout) ;
// supprimer Carole emporte son Réseau, son parcours et son carnet (clés étrangères en cascade).
const BOTH = `('${BEN}', '${CAROLE}')`;
const CLEAN = `delete from reseau.carnet_entry where owner_id in ${BOTH}; delete from reseau.self_tie where owner_id in ${BOTH};
  delete from reseau.person_link where owner_id in ${BOTH}; delete from reseau.person_organization where owner_id in ${BOTH};
  delete from reseau.organization_alias where owner_id in ${BOTH}; delete from reseau.person where owner_id in ${BOTH};
  delete from reseau.organization where owner_id in ${BOTH}; delete from auth.users where id = '${CAROLE}';`;

describe("Chemins (PostgREST réel)", { skip: REST && DB ? false : "KAIRO_TEST_REST_URL / KAIRO_TEST_REST_DB_URL absents" }, () => {
  let ben: SupabaseClient;
  let carole: SupabaseClient;

  before(async () => {
    assert.match(REST!, /127\.0\.0\.1|localhost/, "passerelle locale seulement");
    psql(CLEAN);
    psql(`alter table auth.users disable trigger kairo_signup_allowlist;
      insert into auth.users (id, email) values ('${CAROLE}', 'carole@example.org') on conflict do nothing;
      alter table auth.users enable trigger kairo_signup_allowlist;`);
    ben = await signedIn(BEN, "abensur.benjamin@gmail.com");
    carole = await signedIn(CAROLE, "carole@example.org");

    // Le Réseau de Ben, écrit comme l'app l'écrit (schéma `reseau`, RLS propriétaire).
    const t = ben.schema("reseau");
    const [qrt, epfl] = await one<{ id: string }[]>(
      t.from("organization").insert([{ name: "QRT", kind: "entreprise" }, { name: "EPFL", kind: "école" }]).select("id"),
    );
    const [lea, sabrina, quentin] = await one<{ id: string }[]>(
      t
        .from("person")
        .insert([
          { slug: "lea", first_name: "Léa", last_name: "Abensur", tie_kind: "famille", tie_label: "sœur" },
          { slug: "sabrina", first_name: "Sabrina", last_name: "M." },
          { slug: "quentin", first_name: "Quentin", last_name: "R.", location: "Lausanne, Suisse" },
        ])
        .select("id"),
    );
    await one(
      t.from("person_organization").insert([
        { person_id: sabrina.id, org_id: qrt.id, relation_kind: "current", evidence: "Sabrina bosse chez QRT" },
        { person_id: quentin.id, org_id: qrt.id, relation_kind: "current" },
        { person_id: quentin.id, org_id: epfl.id, relation_kind: "past" },
      ]),
    );
    await one(t.from("person_link").insert({ person_a: lea.id, person_b: sabrina.id, kind: "ami" }));
    await one(t.from("self_tie").insert([{ organization_id: epfl.id, relation: "current" }, { city: "Lausanne" }]));

    // Le carnet : lu dans le « navigateur », envoyé par lots comme `importCarnetChunk`.
    const parsed = I.parseCarnet("Connections.csv", LINKEDIN);
    const rows = parsed.rows.map((r) => ({
      first_name: r.firstName, last_name: r.lastName, full_name: r.name, email: r.email, linkedin_url: r.linkedinUrl,
      company: r.company, position: r.position, connected_on: r.connectedOn,
    }));
    const out = await one<{ inserted: number }>(ben.rpc("reseau_carnet_import", { p_source: "linkedin", p_import_id: randomUUID(), p_rows: rows }));
    assert.equal(out.inserted, 2);
  });

  after(() => {
    if (REST && DB) psql(CLEAN);
  });

  it("sans alias, « Qube Research & Technologies » ne trouve rien de « QRT » : jamais de rapprochement deviné", async () => {
    const load = await S.readPathInput(ben, "Qube Research & Technologies", "2026-10-20");
    assert.ok(load);
    const r = P.findPaths(load.input);
    assert.equal(r.target.matched, false);
    assert.equal(r.paths.length, 0);
  });

  it("avec l'alias posé par Ben : la sœur (2e degré), le carnet (1er degré), l'ancien de l'EPFL sans chemin", async () => {
    await one(ben.rpc("reseau_link_company", { p_company: "Qube Research & Technologies", p_organization_id: (await one<{ id: string }[]>(ben.schema("reseau").from("organization").select("id").eq("name", "QRT")))[0].id }));
    const load = await S.readPathInput(ben, "Qube Research & Technologies", "2026-10-20");
    assert.ok(load);
    assert.deepEqual(load.features, { search: true, carnet: true, self: true, ties: true });
    assert.equal(load.organization?.name, "QRT");
    const r = P.findPaths(load.input);
    assert.deepEqual(
      r.paths.map((p) => p.sentence),
      [
        "Nora Kahn (ton carnet LinkedIn, depuis févr. 2025) → travaille chez QRT (Quant Researcher)",
        "Léa Abensur (sœur) → Sabrina M. (ami·e) → travaille chez QRT",
      ],
    );
    assert.deepEqual(r.paths[1].end.proof, { kind: "note_capture", label: "note de la Capture", quote: "Sabrina bosse chez QRT" });
    assert.deepEqual(
      r.others.map((o) => [o.person.name, o.affinities.map((a) => a.phrase)]),
      [["Quentin R.", ["EPFL, comme toi", "à Lausanne, comme toi"]]],
    );
  });

  it("le Réseau, le parcours et le carnet de Ben restent à lui : Carole ne voit rien", async () => {
    const load = await S.readPathInput(carole, "Qube Research & Technologies", "2026-10-20");
    assert.ok(load);
    const r = P.findPaths(load.input);
    assert.equal(r.target.matched, false);
    assert.deepEqual([r.paths.length, r.others.length, load.input.carnet.length, load.input.self.length], [0, 0, 0, 0]);
    const summary = await S.readCarnetSummary(carole);
    assert.deepEqual(summary, []);
    const ignored = await carole.schema("reseau").from("carnet_entry").update({ dismissed: true }).neq("source", "").select("id");
    assert.deepEqual(ignored.data ?? [], []);
  });

  it("« Ignorer » une personne du carnet : elle ne revient pas, même après un nouvel import du même fichier", async () => {
    const t = ben.schema("reseau");
    await one(t.from("carnet_entry").update({ dismissed: true }).eq("full_name", "Nora Kahn"));
    const parsed = I.parseCarnet("Connections.csv", LINKEDIN);
    const rows = parsed.rows.map((r) => ({ first_name: r.firstName, last_name: r.lastName, full_name: r.name, email: r.email, linkedin_url: r.linkedinUrl, company: r.company, position: r.position, connected_on: r.connectedOn }));
    const again = await one<{ inserted: number; updated: number }>(ben.rpc("reseau_carnet_import", { p_source: "linkedin", p_import_id: randomUUID(), p_rows: rows }));
    assert.deepEqual([again.inserted, again.updated], [0, 2]);
    const load = await S.readPathInput(ben, "Qube Research & Technologies", "2026-10-20");
    const r = P.findPaths(load!.input);
    assert.deepEqual(r.paths.map((p) => p.people.at(-1)!.name), ["Sabrina M."]);
  });

  it("effacer le carnet LinkedIn : plus aucune ligne, le Réseau intact", async () => {
    const gone = await one<{ id: string }[]>(ben.schema("reseau").from("carnet_entry").delete().eq("source", "linkedin").select("id"));
    assert.equal(gone.length, 2);
    assert.deepEqual(await S.readCarnetSummary(ben), []);
    assert.equal(Number(psql(`select count(*) from reseau.person where owner_id = '${BEN}'`)), 3);
  });
});
