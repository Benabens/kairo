/**
 * Bout en bout — le paywall (migrations 140-141) à travers un VRAI PostgREST, deux comptes et
 * le propriétaire, avec le vrai client supabase-js : jeton signé → rôle `authenticated` + RLS,
 * comme en prod. Puis le webhook Stripe en MODE TEST : un événement signé (secret de test) passe
 * par la vraie route `/api/billing/webhook` et la RPC `billing_apply` — l'accès s'ouvre aussitôt.
 *
 *   cd scraper && ./tests/pg/embedded.sh up && ./tests/pg/rest.sh up     # affiche les deux variables
 *   cd ../app && KAIRO_TEST_REST_URL=http://127.0.0.1:54380 \
 *     KAIRO_TEST_REST_DB_URL=postgresql://postgres@127.0.0.1:54329/kairo_rest npx tsx --test src/lib/__tests__/paywall-rest.test.mts
 *
 * Sauté sans ces deux variables. Jamais la prod, jamais Stripe : aucune requête ne sort.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHmac } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, describe, it } from "node:test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import Stripe from "stripe";

const REST = process.env.KAIRO_TEST_REST_URL;
const DB = process.env.KAIRO_TEST_REST_DB_URL;
const SECRET = process.env.KAIRO_TEST_JWT_SECRET ?? "kairo-local-test-secret-not-a-real-key-0123456789";
const BEN = "18142fb3-2c50-439b-b672-07f75ea2f332";
const ALICE = "a11ce000-0000-4000-8000-00000000fa1d"; // abonnée
const BOB = "b0b00000-0000-4000-8000-00000000fa1d"; // sans abonnement (ancien compte « gratuit »)
const WEBHOOK_SECRET = "whsec_test_paywall_local_0123456789";
const RPC_SECRET = "billing-rpc-secret-de-test-paywall";

const b64 = (v: string | Buffer) => Buffer.from(v).toString("base64url");
function jwt(claims: Record<string, unknown>): string {
  const body = `${b64(JSON.stringify({ alg: "HS256", typ: "JWT" }))}.${b64(JSON.stringify(claims))}`;
  return `${body}.${createHmac("sha256", SECRET).update(body).digest("base64url")}`;
}
const ANON = jwt({ role: "anon" });

// `server-only` : marqueur du bundler de Next, neutralisé hors de lui (voir copilot-routes.test.mts).
const require = createRequire(import.meta.url);
const marker = require.resolve("server-only");
require.cache[marker] = { id: marker, filename: marker, loaded: true, exports: {} } as unknown as NodeJS.Module;

// La route du webhook lit sa config à l'appel : clés de TEST seulement.
if (REST) {
  process.env.NEXT_PUBLIC_SUPABASE_URL = REST;
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = ANON;
  process.env.STRIPE_SECRET_KEY = "sk_test_paywall_local";
  process.env.STRIPE_WEBHOOK_SECRET = WEBHOOK_SECRET;
  process.env.BILLING_RPC_SECRET = RPC_SECRET;
}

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

const CLEAN = `
  update public.kairo_config set paywall = false;
  delete from public.billing_secret where value = '${RPC_SECRET}';
  delete from public.billing_event where id like 'evt_paywall_%';
  delete from auth.users where id in ('${ALICE}', '${BOB}');
  delete from public.todo where user_id = '${BEN}' and text = 'Tâche de Ben (paywall)';`;

async function access(sb: SupabaseClient): Promise<boolean> {
  const { data, error } = await sb.rpc("kairo_has_access");
  assert.equal(error, null);
  return data === true;
}

async function todos(sb: SupabaseClient): Promise<string[]> {
  const { data, error } = await sb.from("todo").select("text");
  assert.equal(error, null);
  return ((data ?? []) as { text: string }[]).map((r) => r.text);
}

describe("paywall de bout en bout (PostgREST local, deux comptes + propriétaire)", { skip: !REST || !DB }, () => {
  let alice: SupabaseClient;
  let bob: SupabaseClient;
  let ben: SupabaseClient;

  before(async () => {
    assert.equal(psql("select to_regclass('kairo_test.applied') is not null"), "t", "base non créée par rest.sh");
    psql(`${CLEAN}
      update public.kairo_config set signup_open = true;
      insert into auth.users (id, email) values ('${ALICE}', 'alice-paywall@example.com'), ('${BOB}', 'bob-paywall@example.com');
      update public.kairo_config set signup_open = false;
      insert into public.subscription (user_id, plan, status, current_period_end)
        values ('${ALICE}', 'pro', 'active', now() + interval '20 days');
      insert into public.todo (user_id, text) values
        ('${ALICE}', 'Tâche d''Alice'), ('${BOB}', 'Tâche de Bob'), ('${BEN}', 'Tâche de Ben (paywall)');
      insert into public.billing_secret (value) values ('${RPC_SECRET}');
      update public.kairo_config set paywall = true;`);
    [alice, bob, ben] = await Promise.all([
      signedIn(ALICE, "alice-paywall@example.com"),
      signedIn(BOB, "bob-paywall@example.com"),
      signedIn(BEN, "abensur.benjamin@gmail.com"),
    ]);
  });

  after(() => {
    if (REST && DB) psql(CLEAN);
  });

  it("sans abonnement : rien ne se lit, rien ne s'écrit, rien ne s'enfile — sauf sa ligne d'abonnement", async () => {
    assert.equal(await access(bob), false);
    assert.deepEqual(await todos(bob), []);
    const write = await bob.from("todo").insert({ text: "Relancer Léa" });
    assert.match(write.error?.message ?? "", /row-level security/);
    const offers = await bob.from("my_opportunity").select("id").limit(5);
    assert.deepEqual([offers.error, offers.data], [null, []]);
    const people = await bob.schema("reseau").from("person").select("id");
    assert.deepEqual([people.error, people.data], [null, []]);
    const job = await bob.rpc("llm_job_enqueue", { p_kind: "rescore", p_payload: {} });
    assert.match(job.error?.message ?? "", /Abonnement Kairo requis/);
    const sub = await bob.from("subscription").select("status");
    assert.deepEqual([sub.error, sub.data], [null, []]);
  });

  it("sans abonnement, ses données restent à lui : l'export les rend", async () => {
    const { data, error } = await bob.rpc("kairo_account_export");
    assert.equal(error, null);
    const manifest = data as { account: { email: string }; sections: { section: string; rows: number }[] };
    assert.equal(manifest.account.email, "bob-paywall@example.com");
    assert.equal(manifest.sections.find((s) => s.section === "todo")?.rows, 1);
    const page = await bob.rpc("kairo_account_export_page", { p_section: "todo", p_after: null, p_limit: 1000 });
    assert.equal(page.error, null);
    const { rows, next } = page.data as { rows: { text: string }[]; next: unknown };
    assert.deepEqual([rows.map((t) => t.text), next], [["Tâche de Bob"], null]);
  });

  it("l'abonnée passe et ne voit que ses lignes ; le propriétaire passe sans abonnement", async () => {
    assert.equal(await access(alice), true);
    assert.deepEqual(await todos(alice), ["Tâche d'Alice"]);
    const write = await alice.from("todo").insert({ text: "Préparer le CV" }).select("text");
    assert.equal(write.error, null);
    assert.equal(await access(ben), true);
    assert.ok((await todos(ben)).includes("Tâche de Ben (paywall)"));
  });

  it("webhook Stripe (mode test) : l'abonnement de Bob arrive, l'accès s'ouvre aussitôt ; résilié, il se referme", async () => {
    const { POST } = await import("../../app/api/billing/webhook/route");
    const stripe = new Stripe("sk_test_paywall_local");
    const send = async (event: object) => {
      const body = JSON.stringify(event);
      const header = stripe.webhooks.generateTestHeaderString({ payload: body, secret: WEBHOOK_SECRET });
      const res = await POST(new Request("http://localhost/api/billing/webhook", { method: "POST", body, headers: { "stripe-signature": header } }));
      return { status: res.status, body: (await res.json()) as { applied?: boolean } };
    };
    const subscription = (id: string, type: string, status: string) => ({
      id,
      object: "event",
      type,
      data: {
        object: {
          id: "sub_paywall_bob",
          object: "subscription",
          customer: "cus_paywall_bob",
          status,
          metadata: { app: "kairo", user_id: BOB },
          items: { data: [{ current_period_end: Math.floor(Date.now() / 1000) + 30 * 86400, price: { product: "kairo_pro" } }] },
          trial_end: null,
        },
      },
    });

    // Une signature fausse ne touche à rien.
    const forged = await POST(new Request("http://localhost/api/billing/webhook", { method: "POST", body: "{}", headers: { "stripe-signature": "t=1,v1=00" } }));
    assert.equal(forged.status, 400);
    assert.equal(await access(bob), false);

    const created = await send(subscription("evt_paywall_1", "customer.subscription.created", "active"));
    assert.deepEqual([created.status, created.body.applied], [200, true]);
    assert.equal(await access(bob), true);
    assert.deepEqual(await todos(bob), ["Tâche de Bob"]); // ses données, intactes
    // Stripe rejoue l'événement : appliqué une seule fois.
    assert.equal((await send(subscription("evt_paywall_1", "customer.subscription.created", "active"))).body.applied, false);

    // Fin de période après résiliation : l'abonnement est supprimé chez Stripe, l'accès se referme.
    const deleted = await send(subscription("evt_paywall_2", "customer.subscription.deleted", "canceled"));
    assert.deepEqual([deleted.status, deleted.body.applied], [200, true]);
    assert.equal(await access(bob), false);
    assert.deepEqual(await todos(bob), []);
    assert.equal(psql(`select count(*) from public.todo where user_id = '${BOB}'`), "1"); // rien d'effacé
  });

  it("drapeau éteint : chacun retrouve l'app et ses données, sans rien avoir perdu", async () => {
    psql("update public.kairo_config set paywall = false;");
    assert.equal(await access(bob), true);
    assert.deepEqual(await todos(bob), ["Tâche de Bob"]);
  });
});
