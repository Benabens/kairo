/**
 * Bout en bout — « Mon CV » côté app, deux comptes, à travers un VRAI PostgREST (migration 165).
 *
 * Les fonctions des actions serveur (`lib/cv/db.ts`) avec le vrai client supabase-js, sous la
 * session d'un compte : jeton signé → rôle `authenticated` + RLS, comme en prod. Le worker est
 * joué par une écriture directe en base (il est prouvé de son côté : scraper/tests/test_cv_sheet.py).
 *
 *   cd scraper && ./tests/pg/embedded.sh up && ./tests/pg/rest.sh up     # affiche les deux variables
 *   cd ../app && KAIRO_TEST_REST_URL=… KAIRO_TEST_REST_DB_URL=… npx tsx --test src/lib/__tests__/cv-rest.test.mts
 *
 * Sauté sans ces deux variables. Jamais la prod : passerelle locale et base `kairo_rest`
 * seulement. Le CV est fictif.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHmac } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { parsePrep } from "../cv/interview.ts";
import { planSplit } from "../cv/plan.ts";
import { editItem, setNotes } from "../cv/sheet.ts";
import { linesFromText, splitCv } from "../cv/split.ts";

const REST = process.env.KAIRO_TEST_REST_URL;
const DB = process.env.KAIRO_TEST_REST_DB_URL;
const SECRET = process.env.KAIRO_TEST_JWT_SECRET ?? "kairo-local-test-secret-not-a-real-key-0123456789";
const BEN = "18142fb3-2c50-439b-b672-07f75ea2f332";
const CAROLE = "ca401e00-0000-4000-8000-00000c0ffee1";

const b64 = (v: string | Buffer) => Buffer.from(v).toString("base64url");
function jwt(claims: Record<string, unknown>): string {
  const body = `${b64(JSON.stringify({ alg: "HS256", typ: "JWT" }))}.${b64(JSON.stringify(claims))}`;
  return `${body}.${createHmac("sha256", SECRET).update(body).digest("base64url")}`;
}
const ANON = jwt({ role: "anon" });

const D = await import("../cv/db.ts");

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

const CV = `Carole Fictive
carole@example.org

EXPÉRIENCE
Atelier Rhône — Analyste de données (stage) · 2025
• Automatisé le rapport hebdomadaire avec pandas, de 4 h à 20 minutes

PROJETS
Carnet — simulateur de carnet d'ordres · carnet-sim.dev
`;
const CLEAN = `delete from public.llm_job where kind = 'cv_sheet';
  delete from public.rate_limit_counter where scope = 'cv_sheet';
  delete from public.cv_line where user_id = '${BEN}';
  delete from auth.users where id = '${CAROLE}';`;

describe("Mon CV (PostgREST réel)", { skip: REST && DB ? false : "KAIRO_TEST_REST_URL / KAIRO_TEST_REST_DB_URL absents" }, () => {
  let ben: SupabaseClient;
  let carole: SupabaseClient;

  before(async () => {
    assert.match(REST!, /127\.0\.0\.1|localhost/, "passerelle locale seulement");
    assert.equal(psql("select to_regclass('kairo_test.applied') is not null"), "t", "base non créée par rest.sh");
    psql(`${CLEAN}
      update public.kairo_config set signup_open = true;
      insert into auth.users (id, email) values ('${CAROLE}', 'carole-cv@example.com');
      update public.kairo_config set signup_open = false;`);
    ben = await signedIn(BEN, "proprietaire@example.com");
    carole = await signedIn(CAROLE, "carole-cv@example.com");
  });
  after(() => {
    if (REST && DB) psql(CLEAN);
  });

  it("un découpage s'enregistre d'un coup, puces rangées, en-tête écarté ; un autre compte n'en voit rien", async () => {
    await D.saveSplit(carole, planSplit([], splitCv(linesFromText(CV)), () => crypto.randomUUID()));
    const read = await D.readCv(carole);
    assert.ok(read.available);
    assert.deepEqual(read.lines.map((l) => [l.position, l.kind, l.text]), [
      [0, "experience", "Atelier Rhône — Analyste de données (stage) · 2025"],
      [1, "bullet", "Automatisé le rapport hebdomadaire avec pandas, de 4 h à 20 minutes"],
      [2, "project", "Carnet — simulateur de carnet d'ordres · carnet-sim.dev"],
    ]);
    assert.equal(read.lines[1].parentId, read.lines[0].id);
    const theirs = await D.readCv(ben);
    assert.ok(theirs.available);
    assert.deepEqual(theirs.lines, []);
  });

  it("la fiche est à la personne, la proposition au worker ; relue telle quelle", async () => {
    const read = await D.readCv(carole);
    assert.ok(read.available);
    const bullet = read.lines[1];
    await D.saveSheet(carole, bullet.id, setNotes(bullet.sheet, "Les ventes arrivaient en CSV."));
    // Le compte n'écrit pas une proposition à la place du modèle.
    const forged = await carole.from("cv_line").update({ proposal: { story: {} } }).eq("id", bullet.id);
    assert.ok(forged.error, "écriture de la proposition refusée");
    // Le worker l'écrit (service_role, ici en direct).
    const proposal = { story: { action: { text: "J'ai écrit un script pandas.", sources: [{ ref: bullet.id, quote: "avec pandas" }] } }, figures: [], diagram: null, questions: [], pitfalls: [], dontClaim: [] };
    psql(`update public.cv_line set proposal = '${JSON.stringify(proposal).replace(/'/g, "''")}'::jsonb, proposal_at = now() where id = '${bullet.id}'`);
    const again = await D.readCv(carole);
    assert.ok(again.available);
    assert.equal(again.lines[1].sheet.notes, "Les ventes arrivaient en CSV.");
    assert.equal(again.lines[1].proposal?.story.action?.text, "J'ai écrit un script pandas.");
    // Bob — ici le propriétaire — ne touche pas à la fiche d'un autre.
    await D.saveSheet(ben, bullet.id, setNotes(bullet.sheet, "piraté"));
    assert.equal(psql(`select sheet->>'notes' from public.cv_line where id = '${bullet.id}'`), "Les ventes arrivaient en CSV.");
  });

  it("l'attente d'une proposition ne relit que la file des lignes demandées, jamais celles d'un autre compte", async () => {
    const read = await D.readCv(carole);
    assert.ok(read.available);
    const [first, second] = read.lines;
    const queue = await D.readCvQueue(carole, [second.id]);
    assert.deepEqual(queue.map((q) => q.id), [second.id]);
    assert.equal(queue[0].proposal?.story.action?.text, "J'ai écrit un script pandas.");
    // Ni texte ni fiche : les seules colonnes du worker.
    assert.deepEqual(Object.keys(queue[0]).sort(), ["id", "proposal", "proposalAt", "proposalError", "proposalRetryAt", "requestedAt"]);
    assert.deepEqual(await D.readCvQueue(ben, [first.id, second.id]), []);
    assert.deepEqual(await D.readCvQueue(carole, []), []);
  });

  it("demander des propositions ouvre un job par compte, au bon backend", async () => {
    const read = await D.readCv(carole);
    assert.ok(read.available);
    await D.requestSheets(carole, read.lines.map((l) => l.id));
    assert.equal(psql(`select backend || '|' || status from public.llm_job where kind = 'cv_sheet' and user_id = '${CAROLE}'`), "sdk|queued");
    assert.equal(psql(`select count(*) from public.cv_line where user_id = '${CAROLE}' and requested_at is not null`), "3");
    await assert.rejects(D.requestSheets(ben, [read.lines[0].id]), /n'est plus dans ton CV|recharge/);
    await D.saveSplit(ben, planSplit([], splitCv(linesFromText(CV)), () => crypto.randomUUID()));
    const mine = await D.readCv(ben);
    assert.ok(mine.available);
    await D.requestSheets(ben, [mine.lines[0].id]);
    assert.equal(psql(`select backend from public.llm_job where kind = 'cv_sheet' and user_id = '${BEN}'`), "claude-cli");
  });

  it("relire le CV garde la fiche d'une ligne retrouvée et retire, sans la perdre, une ligne préparée qui disparaît", async () => {
    const before = await D.readCv(carole);
    assert.ok(before.available);
    const shorter = CV.replace("• Automatisé le rapport hebdomadaire avec pandas, de 4 h à 20 minutes\n", "");
    await D.saveSplit(carole, planSplit(D.savedLines(before.lines), splitCv(linesFromText(shorter)), () => crypto.randomUUID()));
    const after = await D.readCv(carole);
    assert.ok(after.available);
    assert.deepEqual(after.lines.filter((l) => !l.retiredAt).map((l) => l.id), [before.lines[0].id, before.lines[2].id]);
    const retired = after.lines.find((l) => l.retiredAt);
    assert.equal(retired?.id, before.lines[1].id);
    assert.equal(retired?.sheet.notes, "Les ventes arrivaient en CSV.");
  });

  it("la préparation d'un entretien et les réponses préparées restent au compte", async () => {
    const opp = psql(`insert into public.opportunity (space, kind, title, company, url, dedupe_hash)
      values ('internship', 'internship', 'Data Analyst Intern', 'Nordlys', 'https://example.org/cv-rest', 'cv-rest-hash') returning id`);
    const app = psql(`insert into public.application (opportunity_id, user_id, status) values ('${opp}', '${CAROLE}', 'interview') returning id`);
    const read = await D.readCv(carole);
    assert.ok(read.available);
    const prep = parsePrep({ pinned: [read.lines[2].id], questions: [{ id: "q1", text: "Pourquoi Nordlys ?", answer: "" }] });
    await D.savePrep(carole, app, prep);
    assert.deepEqual((await D.readPrep(carole, app)).pinned, [read.lines[2].id]);
    assert.deepEqual(await D.readPrep(ben, app), parsePrep(null));
    await assert.rejects(D.savePrep(ben, app, prep));
    await D.saveAnswer(carole, "common.parle-moi-de-toi", "Version courte.");
    assert.deepEqual(await D.readAnswers(carole), { "common.parle-moi-de-toi": "Version courte." });
    assert.deepEqual(await D.readAnswers(ben), {});
    await D.saveAnswer(carole, "common.parle-moi-de-toi", "");
    assert.deepEqual(await D.readAnswers(carole), {});
    psql(`delete from public.opportunity where id = '${opp}'`);
  });

  it("une fiche reste bornée : un élément mal formé n'entre pas", async () => {
    const read = await D.readCv(carole);
    assert.ok(read.available);
    const line = read.lines[0];
    const sheet = editItem(line.sheet, "links", { id: "l1", url: "javascript:alert(1)", label: "x", kind: "other" });
    await D.saveSheet(carole, line.id, sheet);
    assert.equal(psql(`select jsonb_array_length(coalesce(sheet->'links', '[]'::jsonb)) from public.cv_line where id = '${line.id}'`), "0");
  });
});
