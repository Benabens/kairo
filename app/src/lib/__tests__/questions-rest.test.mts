/**
 * Bout en bout — la banque de questions (migration 195), deux comptes, à travers un VRAI
 * PostgREST : la couche de données de l'app (`questions/db.ts`) sous la session d'un compte
 * (jeton signé → rôle `authenticated` + RLS, comme en prod), et l'import (`writePlan`) qui
 * garde une réponse orale en prose.
 *
 *   cd scraper && ./tests/pg/embedded.sh up && ./tests/pg/rest.sh up     # affiche les deux variables
 *   cd ../app && KAIRO_TEST_REST_URL=… KAIRO_TEST_REST_DB_URL=… npx tsx --test src/lib/__tests__/questions-rest.test.mts
 *
 * Sauté sans ces deux variables. Jamais la prod. Les questions sont INVENTÉES.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHmac } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const REST = process.env.KAIRO_TEST_REST_URL;
const DB = process.env.KAIRO_TEST_REST_DB_URL;
const SECRET = process.env.KAIRO_TEST_JWT_SECRET ?? "kairo-local-test-secret-not-a-real-key-0123456789";
const BEN = "18142fb3-2c50-439b-b672-07f75ea2f332";
const ELIA = "e1a00000-0000-4000-8000-00000000e1a0";

const b64 = (v: string | Buffer) => Buffer.from(v).toString("base64url");
function jwt(claims: Record<string, unknown>): string {
  const body = `${b64(JSON.stringify({ alg: "HS256", typ: "JWT" }))}.${b64(JSON.stringify(claims))}`;
  return `${body}.${createHmac("sha256", SECRET).update(body).digest("base64url")}`;
}
const ANON = jwt({ role: "anon" });

const Q = await import("../questions/db.ts");
const { planImport } = await import("../interviews/import.ts");
const { writePlan } = await import("../interviews/import-write.ts");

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

/** Un entretien technique oral, exporté au format de l'import (« schema_version 1 »). */
const ORAL = {
  schema_version: 1,
  assessment: { id: "globex-oral", company: "Globex", date: "2026-10-12", kind: "technical", takeaways: "Revoir les hooks." },
  exercises: [
    {
      id: "q1",
      title: "What are React hooks?",
      kind: "Question orale",
      responses: [{ id: "r1", kind: "Ce que j'ai répondu", language: "text", body: "Des fonctions de React, je crois." }],
    },
    { id: "q2", title: "Tell me about yourself", kind: "Question orale" },
  ],
};

async function questionOf(sb: SupabaseClient, id: string) {
  const bank = await Q.readBank(sb);
  assert.ok(bank.available);
  const q = bank.questions.find((x) => x.id === id);
  assert.ok(q, "question introuvable");
  return q;
}

const CLEAN = `delete from public.interview where user_id in ('${BEN}', '${ELIA}');
  delete from public.company_process where user_id in ('${BEN}', '${ELIA}');
  delete from auth.users where id = '${ELIA}';`;

describe("Questions (PostgREST réel)", { skip: REST && DB ? false : "KAIRO_TEST_REST_URL / KAIRO_TEST_REST_DB_URL absents" }, () => {
  let ben: SupabaseClient;
  let elia: SupabaseClient;
  let ids: Record<string, string> = {};

  before(async () => {
    assert.match(REST!, /127\.0\.0\.1|localhost/, "passerelle locale seulement");
    assert.equal(psql("select to_regclass('kairo_test.applied') is not null"), "t", "base non créée par rest.sh");
    psql(`${CLEAN}
      update public.kairo_config set signup_open = true;
      insert into auth.users (id, email) values ('${ELIA}', 'elia-questions@example.com');
      update public.kairo_config set signup_open = false;`);
    ben = await signedIn(BEN, "proprietaire@example.com");
    elia = await signedIn(ELIA, "elia-questions@example.com");
    const planned = planImport(ORAL, {});
    assert.ok(planned.ok);
    const report = await writePlan(elia, ELIA, planned.plan, { read: async () => null }, { upload: async () => "ok" as const }, { markProcess: false });
    assert.equal(report.exercises, 2);
    ids = Object.fromEntries(
      psql(`select title || '=' || id from public.interview_exercise where user_id = '${ELIA}'`).split("\n").map((l) => l.split("=")),
    );
  });
  after(() => {
    if (REST && DB) psql(CLEAN);
  });

  it("l'import garde la réponse orale en prose et « ce que j'en retiens »", () => {
    assert.equal(psql(`select language from public.interview_answer where user_id = '${ELIA}'`), "text");
    assert.equal(psql(`select takeaways from public.interview where user_id = '${ELIA}'`), "Revoir les hooks.");
  });

  it("la banque se lit sous la session du compte : questions, compétences proposées, état par défaut", async () => {
    const bank = await Q.readBank(elia);
    assert.ok(bank.available);
    assert.equal(bank.stateAvailable, true);
    assert.deepEqual(bank.questions.map((q) => [q.title, q.review.status, q.tags.map((t) => `${t.key}:${t.origin}`)]), [
      ["What are React hooks?", "to_review", ["react:rule"]],
      ["Tell me about yourself", "to_review", ["behavioral:rule"]],
    ]);
    assert.equal(bank.questions[0].answerCount, 1);
    const answers = await Q.readAnswers(elia, [ids["What are React hooks?"]]);
    assert.deepEqual(answers[ids["What are React hooks?"]].map((a) => [a.language, a.code]), [["text", "Des fonctions de React, je crois.\n"]]);
  });

  it("réviser, écrire la réponse modèle, garder / retirer / créer une compétence — et rien de tout ça chez l'autre compte", async () => {
    const hooks = ids["What are React hooks?"];
    assert.deepEqual((await Q.markReview(elia, hooks, "learning")).reviewCount, 1);
    const second = await Q.markReview(elia, hooks, "mastered");
    assert.deepEqual([second.status, second.reviewCount], ["mastered", 2]);
    const saved = await Q.saveReviewText(elia, ELIA, hooks, "modelAnswer", "useState, useEffect…");
    assert.deepEqual([saved.status, saved.modelAnswer, saved.reviewCount], ["mastered", "useState, useEffect…", 2]);
    await Q.setTag(elia, ELIA, hooks, "react", null, "removed");
    await Q.setTag(elia, ELIA, hooks, "frontend", null, "added");
    await Q.setTag(elia, ELIA, hooks, "cycle-de-vie", "Cycle de vie", "added");
    let q = await questionOf(elia, hooks);
    assert.deepEqual(q.tags.map((t) => t.label), ["Cycle de vie", "Web front-end"]);
    assert.deepEqual(q.removed.map((t) => t.key), ["react"]);
    // La proposition revient quand la personne efface son retrait.
    await Q.setTag(elia, ELIA, hooks, "react", null, "none");
    q = await questionOf(elia, hooks);
    assert.deepEqual(q.tags.map((t) => t.key), ["react", "cycle-de-vie", "frontend"]);

    // L'autre compte : rien à lire, rien à écrire sur ces questions.
    const bens = await Q.readBank(ben);
    assert.ok(bens.available);
    assert.equal(bens.questions.length, 0);
    await assert.rejects(Q.markReview(ben, hooks, "learning"), /n'existe plus/);
    await assert.rejects(Q.setTag(ben, BEN, hooks, "sql", null, "added"), /n'existe plus/);
    assert.deepEqual(await Q.readAnswers(ben, [hooks]), {});
    assert.equal(psql(`select count(*) from public.interview_review where user_id = '${BEN}'`), "0");
  });

  it("sans la 195, la banque se lit quand même et dit que le suivi n'est pas disponible", async () => {
    psql("begin; alter table public.interview_review rename to interview_review_hidden; commit; notify pgrst, 'reload schema';");
    try {
      await new Promise((r) => setTimeout(r, 600));
      const bank = await Q.readBank(elia);
      assert.ok(bank.available);
      assert.equal(bank.stateAvailable, false);
      assert.equal(bank.questions.length, 2);
      assert.ok(bank.questions.every((q) => q.review.status === "to_review"));
      await assert.rejects(Q.markReview(elia, ids["What are React hooks?"], "learning"), /pas encore disponible/);
    } finally {
      psql("begin; alter table public.interview_review_hidden rename to interview_review; commit; notify pgrst, 'reload schema';");
      await new Promise((r) => setTimeout(r, 600));
    }
  });
});
