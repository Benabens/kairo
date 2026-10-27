#!/usr/bin/env node
/**
 * Répétition de la migration 187 (pre-request PostgREST) — base LOCALE seulement, jamais la prod.
 * mcp/docs/repetition-2026-10-27.md.
 *
 * Prouve, pre-request BRANCHÉ puis DÉBRANCHÉ, sur de vraies tables et RPC de l'app :
 *   (a) jeton de l'app (`authenticated` sans client_id), service_role : résultats identiques ;
 *   (b) jeton `kairo_mcp` sans preuve (ou mauvaise preuve), jeton `authenticated` à client_id :
 *       refusés partout (42501) ;
 *   (c) `kairo_mcp` + preuve : exactement ce que lit / écrit le compte (RLS, paywall), rien d'autre ;
 *   (d) anon : identique ;
 *   (e) coût en latence (médiane, p95) et coût de la fonction seule.
 *
 * Deux modes :
 *   --sql  <url superutilisateur>   rejoue la séquence de PostgREST en SQL (session `authenticator`,
 *          `set_config` role / claims / headers, `select kairo_pre_request()`, puis la requête,
 *          dans la même transaction, lecture seule pour un GET) ;
 *   --rest <url PostgREST> --admin <url superutilisateur> --jwt-secret <secret HS256>
 *          le VRAI PostgREST (connecté en `authenticator`, mcp/docs/repetition-2026-10-27.md § 6) ;
 *          le pre-request se débranche par `alter role authenticator reset pgrst.db_pre_request`.
 *
 * Client Postgres : le paquet `pg` (KAIRO_PG_MODULE=/chemin/node_modules/pg, sinon `pg`).
 * Refuse toute base qui n'est pas sur 127.0.0.1 / localhost.
 */
import { createHash } from "node:crypto";

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith("--") ? [...acc, [a.slice(2), all[i + 1]]] : acc), []),
);
const MODE = args.rest ? "rest" : "sql";
const ADMIN_URL = args.sql ?? args.admin;
const N = Number(args.n ?? 200);
if (!ADMIN_URL) {
  console.error("usage : node pre-request-bench.mjs --sql <url> | --rest <url> --admin <url> --jwt-secret <s> [--n 200]");
  process.exit(2);
}
for (const u of [ADMIN_URL, args.rest].filter(Boolean)) {
  if (!["127.0.0.1", "localhost", "[::1]"].includes(new URL(u).hostname)) {
    console.error(`Refusé : ${u} n'est pas une base locale.`);
    process.exit(2);
  }
}
const { default: pg } = await import(process.env.KAIRO_PG_MODULE ?? "pg");

const A = "a1870000-0000-4000-8000-0000000000a1";
const B = "b1870000-0000-4000-8000-0000000000b1";
const OPP = "c1870000-0000-4000-8000-0000000000c1";
const PROOF = "preuve-de-repetition-du-serveur-mcp-0123456789abcdefghij";
const BAD_PROOF = "preuve-de-repetition-du-serveur-mcp-0123456789abcdefghiX";
const LAST_VISIT = "2026-10-01T00:00:00Z";

// Identités (claims d'un jeton, en-têtes de la requête).
const ID = {
  appA: { role: "authenticated", claims: { role: "authenticated", aud: "authenticated", sub: A, email: "a@example.org" } },
  appB: { role: "authenticated", claims: { role: "authenticated", aud: "authenticated", sub: B, email: "b@example.org" } },
  anon: { role: "anon", claims: { role: "anon" } },
  service: { role: "service_role", claims: { role: "service_role" } },
  mcpSansPreuve: { role: "kairo_mcp", claims: { role: "kairo_mcp", aud: "authenticated", sub: A, client_id: "c-banc" } },
  mcpMauvaisePreuve: {
    role: "kairo_mcp",
    claims: { role: "kairo_mcp", aud: "authenticated", sub: A, client_id: "c-banc" },
    headers: { "x-kairo-mcp-proof": BAD_PROOF },
  },
  oauthAuthSansPreuve: { role: "authenticated", claims: { role: "authenticated", aud: "authenticated", sub: A, client_id: "c-banc" } },
  mcpPreuveA: {
    role: "kairo_mcp",
    claims: { role: "kairo_mcp", aud: "authenticated", sub: A, client_id: "c-banc" },
    headers: { "x-kairo-mcp-proof": PROOF },
  },
  mcpPreuveB: {
    role: "kairo_mcp",
    claims: { role: "kairo_mcp", aud: "authenticated", sub: B, client_id: "c-banc" },
    headers: { "x-kairo-mcp-proof": PROOF },
  },
};

// Tables et RPC lues / écrites par l'app (shell, Inbox, Réseau, À faire, abonnement).
const OPS = [
  { name: "todo (lecture)", ro: true, sql: "select id, text from public.todo order by id", rest: ["GET", "/todo?select=id,text&order=id"] },
  { name: "application (lecture)", ro: true, sql: "select id, status from public.application order by id", rest: ["GET", "/application?select=id,status&order=id"] },
  { name: "my_opportunity (lecture)", ro: true, sql: "select id, title from public.my_opportunity order by id limit 20", rest: ["GET", "/my_opportunity?select=id,title&order=id&limit=20"] },
  { name: "subscription (lecture)", ro: true, sql: "select status from public.subscription", rest: ["GET", "/subscription?select=status"] },
  { name: "reseau.person (lecture)", ro: true, sql: "select id from reseau.person order by id", rest: ["GET", "/person?select=id&order=id", null, "reseau"] },
  { name: "rpc kairo_has_access", ro: false, sql: "select public.kairo_has_access() as r", rest: ["POST", "/rpc/kairo_has_access", {}] },
  { name: "rpc shell_bundle", ro: false, sql: `select public.shell_bundle('${LAST_VISIT}'::timestamptz) as r`, rest: ["POST", "/rpc/shell_bundle", { p_last_visit: LAST_VISIT }] },
  { name: "rpc inbox_counts", ro: false, sql: `select public.inbox_counts('${LAST_VISIT}'::timestamptz) as r`, rest: ["POST", "/rpc/inbox_counts", { p_last_visit: LAST_VISIT }] },
  { name: "rpc reseau_bundle", ro: false, sql: "select public.reseau_bundle() as r", rest: ["POST", "/rpc/reseau_bundle", {}] },
  { name: "todo (écriture)", write: true, sql: "insert into public.todo (text) values ('banc 187') returning id", rest: ["POST", "/todo", { text: "banc 187" }] },
  { name: "todo (modification)", write: true, sql: "update public.todo set text = 'banc 187' where text = 'banc 187' returning id", rest: ["PATCH", "/todo?text=eq.banc%20187", { text: "banc 187" }] },
  { name: "todo (suppression)", write: true, sql: "delete from public.todo where text = 'banc 187' returning id", rest: ["DELETE", "/todo?text=eq.banc%20187"] },
];
const CROSS = {
  name: "todo pour l'autre compte",
  write: true,
  sql: `insert into public.todo (user_id, text) values ('${B}', 'intrus') returning id`,
  rest: ["POST", "/todo", { user_id: B, text: "intrus" }],
};

const admin = new pg.Client({ connectionString: ADMIN_URL });
await admin.connect();
const q = (sql, params) => admin.query(sql, params);

async function seed() {
  await q("reset role");
  await q("select set_config('request.jwt.claims', '', false)");
  await q("delete from public.todo where user_id in ($1, $2)", [A, B]);
  await q("delete from public.application where user_id in ($1, $2)", [A, B]);
  await q("delete from public.subscription where user_id in ($1, $2)", [A, B]);
  await q("delete from auth.users where id in ($1, $2)", [A, B]);
  await q("update public.kairo_config set signup_open = true where true");
  await q("insert into auth.users (id, email) values ($1, 'a@example.org'), ($2, 'b@example.org')", [A, B]);
  await q(
    "insert into public.opportunity (id, dedupe_hash, space, kind, title, company, source) values ($1, 'banc-187', 'internship', 'internship', 'Intern', 'Acme', 'custom:test') on conflict (id) do nothing",
    [OPP],
  );
  await q("insert into public.application (user_id, opportunity_id, status) values ($1, $3, 'saved'), ($2, $3, 'saved')", [A, B, OPP]);
  await q("insert into public.todo (user_id, text) values ($1, 'à faire A'), ($2, 'à faire B')", [A, B]);
  await q("insert into public.subscription (user_id, plan, status, current_period_end) values ($1, 'pro', 'active', now() + interval '20 days')", [A]);
  await q("update public.kairo_config set paywall = true where true"); // B sans abonnement : fermé, comme en prod
  await q("delete from kairo_private.mcp_proof where note = 'banc 187'");
  await q("insert into kairo_private.mcp_proof (sha256, note) values (sha256(convert_to($1, 'UTF8')), 'banc 187')", [PROOF]);
}

const hash = (rows) => createHash("sha256").update(JSON.stringify(rows)).digest("hex").slice(0, 12);

// ---------------------------------------------------------------- mode SQL (séquence de PostgREST)
let sqlClient;
async function sqlRequest(id, op, preRequest) {
  const c = sqlClient;
  const headers = JSON.stringify({ "user-agent": "banc-187", ...(id.headers ?? {}) });
  await c.query(`begin isolation level read committed${op.ro ? " read only" : ""}`);
  // Le rôle de connexion de PostgREST : `set role` y est vérifié contre lui, pas contre postgres.
  await c.query("set local session authorization authenticator");
  try {
    await c.query(
      "select set_config('search_path', 'public, extensions', true), set_config('role', $1, true), set_config('request.jwt.claims', $2, true), set_config('request.method', $3, true), set_config('request.path', '/banc', true), set_config('request.headers', $4, true), set_config('request.cookies', '{}', true)",
      [id.role, JSON.stringify(id.claims), op.ro ? "GET" : "POST", headers],
    );
    if (preRequest) await c.query("select public.kairo_pre_request()");
    const r = await c.query(op.sql);
    await c.query("commit");
    return { ok: true, n: r.rowCount, h: op.write ? "" : hash(r.rows) };
  } catch (e) {
    await c.query("rollback");
    return { ok: false, code: e.code, msg: e.message };
  }
}

// ---------------------------------------------------------------- mode REST (vrai PostgREST)
let jwtKey;
async function token(id) {
  if (id.role === "anon") return null;
  const { SignJWT } = await import("jose");
  jwtKey ??= new TextEncoder().encode(args["jwt-secret"]);
  return new SignJWT(id.claims).setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime("10m").sign(jwtKey);
}
async function restRequest(id, op) {
  const [method, path, body, profile] = op.rest;
  const headers = { "content-type": "application/json", prefer: "return=representation", ...(id.headers ?? {}) };
  const t = await token(id);
  if (t) headers.authorization = `Bearer ${t}`;
  if (profile) headers[method === "GET" ? "accept-profile" : "content-profile"] = profile;
  const res = await fetch(`${args.rest.replace(/\/+$/, "")}${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let parsed = null;
  try {
    parsed = JSON.parse(text);
  } catch {}
  if (!res.ok) return { ok: false, code: parsed?.code ?? String(res.status), msg: `${res.status} ${parsed?.message ?? text.slice(0, 80)}` };
  const rows = Array.isArray(parsed) ? parsed : [parsed];
  return { ok: true, n: rows.length, h: op.write ? "" : hash(rows) };
}
async function setPreRequest(on) {
  await q(on ? "alter role authenticator set pgrst.db_pre_request to 'public.kairo_pre_request'" : "alter role authenticator reset pgrst.db_pre_request");
  await q("notify pgrst, 'reload config'");
  await new Promise((r) => setTimeout(r, 1500));
}

const request = async (id, op, on) => (MODE === "sql" ? sqlRequest(id, op, on) : restRequest(id, op));
const sig = (r) => (r.ok ? `ok n=${r.n}${r.h ? ` ${r.h}` : ""}` : `ERR ${r.code}`);

// ---------------------------------------------------------------- scénarios
await seed();
const set = await q(
  "select coalesce(array_to_string(s.setconfig, ','), '') as c from pg_db_role_setting s join pg_roles r on r.oid = s.setrole where r.rolname = 'authenticator'",
);
console.log(`mode ${MODE} — réglage d'authenticator : ${set.rows.map((r) => r.c).join(" | ") || "(aucun)"}`);
if (MODE === "sql") {
  sqlClient = admin; // chaque requête se joue en session `authenticator` (SET LOCAL, voir sqlRequest)
}

const results = [];
const check = (ok, label, detail = "") => {
  results.push(ok);
  console.log(`${ok ? "OK   " : "ÉCHEC"} ${label}${detail ? ` — ${detail}` : ""}`);
};

async function runAll(on) {
  if (MODE === "rest") await setPreRequest(on);
  const out = {};
  for (const [k, id] of Object.entries(ID)) {
    out[k] = [];
    for (const op of OPS) out[k].push(await request(id, op, on));
    out[k].push(await request(id, CROSS, on));
  }
  return out;
}

const off = await runAll(false);
const on = await runAll(true);

console.log("\n(a)(d) non-régression : app A (abonnée), app B (sans abonnement), anon, service_role");
for (const k of ["appA", "appB", "anon", "service"]) {
  OPS.concat(CROSS).forEach((op, i) => {
    check(sig(off[k][i]) === sig(on[k][i]), `${k} · ${op.name}`, `sans ${sig(off[k][i])} / avec ${sig(on[k][i])}`);
  });
}
// Ce que l'app doit pouvoir faire, pre-request branché (garde-fou contre un « tout refusé » identique).
check(on.appA.slice(0, OPS.length).every((r) => r.ok), "appA : toutes les opérations de l'app passent, pre-request branché");
check(
  OPS.slice(0, 5).every((_, i) => !on.anon[i].ok || on.anon[i].n === 0),
  "anon : aucune ligne de compte lue",
);

console.log("\n(b) jeton OAuth sans preuve du serveur : refusé partout");
for (const k of ["mcpSansPreuve", "mcpMauvaisePreuve", "oauthAuthSansPreuve"]) {
  OPS.concat(CROSS).forEach((op, i) => {
    const r = on[k][i];
    check(!r.ok && r.code === "42501", `${k} · ${op.name}`, sig(r));
  });
}

console.log("\n(c) jeton OAuth + preuve : le compte, rien de plus");
OPS.forEach((op, i) => {
  check(sig(on.mcpPreuveA[i]) === sig(on.appA[i]), `mcpPreuveA = appA · ${op.name}`, `${sig(on.mcpPreuveA[i])} / ${sig(on.appA[i])}`);
  check(sig(on.mcpPreuveB[i]) === sig(on.appB[i]), `mcpPreuveB = appB (paywall) · ${op.name}`, `${sig(on.mcpPreuveB[i])} / ${sig(on.appB[i])}`);
});
check(!on.mcpPreuveA[OPS.length].ok, "mcpPreuveA : écrire pour l'autre compte est refusé (RLS)", sig(on.mcpPreuveA[OPS.length]));
check(
  OPS.concat(CROSS).every((_, i) => !off.mcpPreuveA[i].ok),
  "sans pre-request, kairo_mcp ne lit rien même avec la preuve (rôle sans droit : fermé, pas ouvert)",
);

// ---------------------------------------------------------------- (e) latence
console.log(`\n(e) latence, ${N} requêtes par cas, alternées (ms)`);
const q50 = (xs) => xs.toSorted((a, b) => a - b)[Math.floor(xs.length * 0.5)];
const q95 = (xs) => xs.toSorted((a, b) => a - b)[Math.floor(xs.length * 0.95)];
const fmt = (x) => x.toFixed(3);
const timed = async (id, op, onFlag) => {
  const t0 = process.hrtime.bigint();
  const r = await request(id, op, onFlag);
  if (!r.ok) throw new Error(`latence : ${op.name} a échoué (${r.code})`);
  return Number(process.hrtime.bigint() - t0) / 1e6;
};
const lat = [];
for (const op of [OPS[0], OPS[6]]) {
  if (MODE === "sql") {
    const offT = [];
    const onT = [];
    const mcpT = [];
    for (let i = 0; i < N; i++) {
      offT.push(await timed(ID.appA, op, false));
      onT.push(await timed(ID.appA, op, true));
      mcpT.push(await timed(ID.mcpPreuveA, op, true));
    }
    lat.push([op.name, offT, onT, mcpT]);
  } else {
    await setPreRequest(false);
    const offT = [];
    for (let i = 0; i < N; i++) offT.push(await timed(ID.appA, op, false));
    await setPreRequest(true);
    const onT = [];
    const mcpT = [];
    for (let i = 0; i < N; i++) {
      onT.push(await timed(ID.appA, op, true));
      mcpT.push(await timed(ID.mcpPreuveA, op, true));
    }
    lat.push([op.name, offT, onT, mcpT]);
  }
}
for (const [name, offT, onT, mcpT] of lat) {
  console.log(
    `${name} : app sans pre-request médiane ${fmt(q50(offT))} p95 ${fmt(q95(offT))} · app avec ${fmt(q50(onT))} p95 ${fmt(q95(onT))} (Δ médiane ${fmt(q50(onT) - q50(offT))}) · MCP avec preuve ${fmt(q50(mcpT))} p95 ${fmt(q95(mcpT))}`,
  );
}

// Coût de la fonction seule, côté serveur (sans aller-retour réseau).
admin.on("notice", (n) => console.log(n.message));
await q("begin");
await q(`do $$
declare t0 timestamptz; i int; app_us float8; mcp_us float8;
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"${A}"}', true);
  perform set_config('request.headers', '{"user-agent":"banc"}', true);
  t0 := clock_timestamp();
  for i in 1..5000 loop perform public.kairo_pre_request(); end loop;
  app_us := extract(epoch from clock_timestamp() - t0) * 1e6 / 5000;
  perform set_config('request.headers', '{"x-kairo-mcp-proof":"${PROOF}"}', true);
  t0 := clock_timestamp();
  for i in 1..5000 loop perform kairo_private.mcp_proof_ok(); end loop;
  mcp_us := extract(epoch from clock_timestamp() - t0) * 1e6 / 5000;
  raise notice 'fonction seule : % µs par appel (jeton de l''app), % µs par vérification de preuve (MCP)', round(app_us::numeric, 2), round(mcp_us::numeric, 2);
end $$`);
await q("rollback");

// ---------------------------------------------------------------- fin
const pass = results.every(Boolean);
console.log(`\n${pass ? "BANC 187 VERT" : "BANC 187 ROUGE"} : ${results.filter(Boolean).length}/${results.length} contrôles`);
try {
  if (MODE === "rest") await setPreRequest(true);
  await q("delete from kairo_private.mcp_proof where note = 'banc 187'");
  await q("delete from public.todo where user_id in ($1, $2)", [A, B]);
  await q("delete from public.application where user_id in ($1, $2)", [A, B]);
  await q("delete from public.subscription where user_id in ($1, $2)", [A, B]);
  await q("delete from auth.users where id in ($1, $2)", [A, B]);
} catch (e) {
  // PGlite (un seul backend) peut garder la session `authenticator` : base jetable, sans effet.
  console.log(`nettoyage non fait (${e.message}) — base de répétition à jeter`);
}
await admin.end();
process.exit(pass ? 0 : 1);
