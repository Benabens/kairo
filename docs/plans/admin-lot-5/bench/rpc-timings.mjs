// Vitesse des RPC de lecture de /admin sur le banc LOCAL (PostgREST + Postgres embarqué), sous le rôle
// `authenticated` avec un vrai jeton signé pour le propriétaire — jamais service-role (il ne passe pas par
// admin_guard ni par la RLS). Chaque RPC : 2 appels de chauffe puis 15 mesurés, médiane et p95 en ms.
// Puis le même jeu avec un compte non propriétaire : chaque appel doit être refusé.
// Lancé par run.sh ; sortie JSON sur stdout (docs/plans/admin-lot-5/rpc-timings.json).
import { createHmac } from "node:crypto";
import { execFileSync } from "node:child_process";

const REST = process.env.KAIRO_REST_URL;
const SECRET = process.env.KAIRO_TEST_JWT_SECRET;
const DB = process.env.KAIRO_TEST_REST_DB_URL;
const TARGET_MS = 200;
const RUNS = 15;

const sql = (q) => execFileSync("psql", ["-X", "-qAt", DB, "-c", q], { encoding: "utf8" }).trim();
const owner = sql("select public.kairo_owner_id()");
const other = sql("select id from auth.users where email = 'lea.martin@example.org'");

function jwt(sub) {
  const b = (v) => Buffer.from(JSON.stringify(v)).toString("base64url");
  const body = `${b({ alg: "HS256", typ: "JWT" })}.${b({ sub, role: "authenticated", aud: "authenticated", iss: "kairo-sim", exp: Math.floor(Date.now() / 1000) + 3600 })}`;
  return `${body}.${createHmac("sha256", SECRET).update(body).digest("base64url")}`;
}

const READS = [
  ["admin_overview", {}],
  ["admin_accounts", {}],
  ["admin_accounts_money", {}],
  ["admin_audit_recent", { p_limit: 20 }],
  ["admin_jobs_health", {}],
  ["admin_health", {}],
  ["admin_money_detail", {}],
  ["admin_ai_detail", {}],
  ["admin_account", { p_user: other }],
  ["admin_account_timeline", { p_user: other }],
  ["admin_account_search", { p_query: "lea", p_limit: 8 }],
];

async function call(token, fn, args) {
  const t0 = performance.now();
  const res = await fetch(`${REST}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}`, apikey: token },
    body: JSON.stringify(args),
  });
  await res.text();
  return { status: res.status, ms: performance.now() - t0 };
}

const q = (xs, p) => xs.toSorted((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(p * xs.length))];
const ownerToken = jwt(owner);
const otherToken = jwt(other);
const out = { target_ms: TARGET_MS, runs: RUNS, role: "authenticated", rpcs: [], refused_for_non_owner: [] };
for (const [fn, args] of READS) {
  for (let i = 0; i < 2; i++) await call(ownerToken, fn, args);
  const ms = [];
  let status = 0;
  for (let i = 0; i < RUNS; i++) {
    const r = await call(ownerToken, fn, args);
    status = r.status;
    ms.push(r.ms);
  }
  const p50 = q(ms, 0.5);
  out.rpcs.push({ fn, status, p50_ms: Math.round(p50 * 10) / 10, p95_ms: Math.round(q(ms, 0.95) * 10) / 10, ok: status === 200 && p50 < TARGET_MS });
  const refused = await call(otherToken, fn, args);
  out.refused_for_non_owner.push({ fn, status: refused.status, ok: refused.status >= 400 });
}
out.all_ok = out.rpcs.every((r) => r.ok) && out.refused_for_non_owner.every((r) => r.ok);
console.log(JSON.stringify(out, null, 2));
for (const r of out.rpcs) console.error(`${r.ok ? "OK   " : "ÉCHEC "}${r.fn} — ${r.status}, médiane ${r.p50_ms} ms, p95 ${r.p95_ms} ms`);
for (const r of out.refused_for_non_owner) if (!r.ok) console.error(`ÉCHEC ${r.fn} répond ${r.status} à un non-propriétaire`);
