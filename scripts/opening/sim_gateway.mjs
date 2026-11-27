// Faux projet Supabase + faux fournisseur d'IA pour la SIMULATION D'OUVERTURE (jamais la prod).
//
// Devant la base de répétition `kairo_rest` (scraper/tests/pg/rest.sh), il donne à l'app et
// aux workers tout ce qu'un vrai parcours d'inscription traverse, sans rien d'extérieur :
//
//   /rest/v1/*               → PostgREST (rôles et RLS réels)
//   /auth/v1/otp             → « envoi » du lien de connexion : crée le compte dans auth.users
//                              à travers le VRAI verrou d'inscription (trigger de la 034) —
//                              refusé par la base = 500 « Database error saving new user »,
//                              comme Supabase Auth ; le courriel atterrit dans /__mailbox
//   /auth/v1/verify          → échange du lien contre une session (jeton signé)
//   /auth/v1/user, /token, /logout, /settings
//   /anthropic/v1/messages   → un modèle factice qui note les offres qu'on lui présente et
//                              déclare des tokens : le worker `sdk` tourne pour de vrai
//                              (quotas, plafonds, journal d'usage), sans un centime
//   /storage/v1/*            → un stockage EN MÉMOIRE (déposer, lister, lire, retirer), chaque
//                              compte limité à son dossier `<id>/…` : le CV déposé à l'accueil
//   /__mailbox, /__llm       → ce que la simulation relit : courriels « envoyés », appels au modèle
//
// N'écoute que sur 127.0.0.1. Lancé par scripts/opening/run.sh.
import { execFileSync } from "node:child_process";
import { createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import http from "node:http";

const PORT = Number(process.env.KAIRO_SIM_PORT ?? 54392);
const UPSTREAM = Number(process.env.KAIRO_POSTGREST_PORT ?? 54391);
// Banc fluidité : délai ajouté à chaque requête PostgREST (la prod répond en ~100 ms une lecture simple, 0 ici) et
// journal des requêtes (`/__trace`). Éteints par défaut : la simulation d'ouverture n'en dépend pas.
const LATENCY_MS = Number(process.env.KAIRO_SIM_LATENCY_MS ?? 0);
const TRACE = process.env.KAIRO_SIM_TRACE === "1";
const trace = [];
const SECRET = process.env.KAIRO_TEST_JWT_SECRET ?? "";
const DB = process.env.KAIRO_TEST_REST_DB_URL ?? "";
if (SECRET.length < 32) throw new Error("KAIRO_TEST_JWT_SECRET : 32 caractères au moins");
if (!/127\.0\.0\.1|localhost/.test(DB) || !/\/kairo_rest$/.test(DB)) {
  throw new Error("KAIRO_TEST_REST_DB_URL : la base locale kairo_rest seulement");
}

const b64 = (v) => Buffer.from(v).toString("base64url");
function sign(claims) {
  const body = `${b64(JSON.stringify({ alg: "HS256", typ: "JWT" }))}.${b64(JSON.stringify(claims))}`;
  return `${body}.${createHmac("sha256", SECRET).update(body).digest("base64url")}`;
}
function claimsOf(authorization) {
  const [head, body, sig] = (authorization ?? "").replace(/^Bearer\s+/i, "").split(".");
  if (!head || !body || !sig) return null;
  const expected = createHmac("sha256", SECRET).update(`${head}.${body}`).digest();
  const given = Buffer.from(sig, "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  return JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
}
/** Une requête SQL sur la base de répétition (superutilisateur local), valeurs passées en variables psql. */
function sql(query, vars = {}) {
  const args = [DB, "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1"];
  for (const [k, v] of Object.entries(vars)) args.push("-v", `${k}=${v}`);
  return execFileSync("psql", [...args, "-f", "-"], { input: query, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] }).trim();
}

const mailbox = []; // { to, link, at }
const llmCalls = []; // { via, model, offers, input_tokens, output_tokens, system }
const links = new Map(); // token_hash → { id, email }
const refresh = new Map(); // refresh_token → { id, email }

function userRow(u) {
  return {
    id: u.id, aud: "authenticated", role: "authenticated", email: u.email,
    email_confirmed_at: "2026-01-01T00:00:00Z", app_metadata: { provider: "email" }, user_metadata: {},
    created_at: "2026-01-01T00:00:00Z",
  };
}
function session(u) {
  const now = Math.floor(Date.now() / 1000);
  const token = randomBytes(18).toString("base64url");
  refresh.set(token, u);
  return {
    access_token: sign({ role: "authenticated", aud: "authenticated", sub: u.id, email: u.email, session_id: randomUUID(), iat: now - 5, exp: now + 3600 }),
    token_type: "bearer", expires_in: 3600, expires_at: now + 3600, refresh_token: token, user: userRow(u),
  };
}
const json = (res, status, body) => {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
};
const readBody = (req) =>
  new Promise((resolve) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      try { resolve(raw ? JSON.parse(raw) : {}); } catch { resolve({}); }
    });
  });

async function auth(req, res, path, query) {
  if (path === "/settings") {
    return json(res, 200, { external: { email: true, google: false }, disable_signup: false, mailer_autoconfirm: false });
  }
  if (path === "/user") {
    const claims = claimsOf(req.headers.authorization);
    if (!claims?.sub) return json(res, 401, { code: 401, error_code: "bad_jwt", msg: "invalid JWT" });
    return json(res, 200, userRow({ id: claims.sub, email: claims.email ?? null }));
  }
  if (path === "/logout") { res.writeHead(204); return res.end(); }
  const body = await readBody(req);
  if (path === "/otp") {
    const email = String(body.email ?? "").trim().toLowerCase();
    if (!/^[^@\s']+@[^@\s']+\.[a-z]{2,}$/.test(email)) return json(res, 422, { code: 422, error_code: "validation_failed", msg: "Unable to validate email address: invalid format" });
    let id = sql("select id from auth.users where lower(email) = :'email'", { email });
    if (!id) {
      if (body.create_user === false) return json(res, 422, { code: 422, error_code: "otp_disabled", msg: "Signups not allowed for otp" });
      try {
        // Le VRAI verrou : le trigger kairo_signup_allowlist décide (kairo_config.signup_open).
        id = sql("insert into auth.users (email) values (:'email') returning id", { email });
      } catch (err) {
        console.log(`[auth] création de ${email} refusée par la base : ${String(err.stderr ?? err).split("\n")[0]}`);
        return json(res, 500, { code: 500, error_code: "unexpected_failure", msg: "Database error saving new user" });
      }
    }
    const tokenHash = randomBytes(24).toString("hex");
    links.set(tokenHash, { id, email });
    const redirect = query.get("redirect_to") ?? "";
    mailbox.push({ to: email, link: `${redirect}?token_hash=${tokenHash}&type=email`, at: new Date().toISOString() });
    return json(res, 200, {});
  }
  if (path === "/verify") {
    const u = links.get(String(body.token_hash ?? ""));
    if (!u) return json(res, 403, { code: 403, error_code: "otp_expired", msg: "Email link is invalid or has expired" });
    links.delete(body.token_hash); // usage unique
    return json(res, 200, session(u));
  }
  if (path === "/token" && query.get("grant_type") === "refresh_token") {
    const u = refresh.get(String(body.refresh_token ?? ""));
    if (!u) return json(res, 400, { code: 400, error_code: "refresh_token_not_found", msg: "Invalid Refresh Token" });
    return json(res, 200, session(u));
  }
  return json(res, 404, { code: 404, msg: `auth : ${path} non simulé` });
}

/** Modèle factice : une note par offre présentée (prompt de scraper/scoring/llm.py), tokens déclarés. */
function answer(params, via) {
  const user = (params.messages ?? []).map((m) => (typeof m.content === "string" ? m.content : JSON.stringify(m.content))).join("\n");
  const system = typeof params.system === "string" ? params.system : JSON.stringify(params.system ?? "");
  const titles = [...user.matchAll(/^Offre (\d+)\nTitre: (.*)$/gm)].map((m) => [Number(m[1]), m[2]]);
  const items = titles.map(([i, title]) => {
    const h = createHmac("sha256", "sim").update(title).digest();
    return { i, score: 35 + (h[0] % 60), reason: "Note de simulation (modèle factice).", kind: "internship" };
  });
  const usage = { input_tokens: Math.ceil((system.length + user.length) / 3.5), output_tokens: 40 * Math.max(1, items.length) };
  llmCalls.push({ via, model: params.model, offers: items.length, ...usage, system });
  return {
    id: `msg_sim_${llmCalls.length}`, type: "message", role: "assistant", model: params.model,
    content: [{ type: "text", text: JSON.stringify({ items }) }],
    stop_reason: "end_turn", stop_sequence: null, usage,
  };
}

/** Message Batches : le lot est « terminé » dès sa soumission, ses résultats rendus en JSONL. */
// Stockage en mémoire. Le navigateur y dépose directement (CORS ouvert : 127.0.0.1 seulement) ;
// un jeton de compte n'écrit et ne lit que son dossier, le rôle service voit tout.
const objects = new Map(); // "bucket/chemin" → { bytes, type, at }
const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, apikey, content-type, x-client-info, x-upsert, cache-control",
  "access-control-allow-methods": "GET, POST, PUT, DELETE, OPTIONS",
};
const readRaw = (req) =>
  new Promise((resolve) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks)));
  });
async function storage(req, res, path) {
  const send = (status, body) => {
    res.writeHead(status, { ...CORS, "content-type": "application/json" });
    res.end(JSON.stringify(body));
  };
  if (req.method === "OPTIONS") {
    res.writeHead(204, { ...CORS, "access-control-allow-headers": String(req.headers["access-control-request-headers"] ?? CORS["access-control-allow-headers"]) });
    return res.end();
  }
  const claims = claimsOf(req.headers.authorization);
  if (!claims) return send(401, { statusCode: "401", error: "Unauthorized", message: "jeton manquant" });
  const mine = (key) => claims.role === "service_role" || key.split("/")[1] === claims.sub;
  const list = /^\/object\/list\/([^/]+)$/.exec(path);
  if (list && req.method === "POST") {
    const body = JSON.parse((await readRaw(req)).toString("utf8") || "{}");
    const prefix = `${list[1]}/${String(body.prefix ?? "").replace(/\/$/, "")}/`;
    const rows = [...objects.entries()]
      .filter(([key]) => key.startsWith(prefix) && mine(key))
      .map(([key, o]) => ({ name: key.slice(prefix.length), o }))
      .filter(({ name }) => !name.includes("/") && (!body.search || name.includes(body.search)))
      .slice(0, Number(body.limit ?? 100))
      .map(({ name, o }) => ({ name, id: randomUUID(), created_at: o.at, updated_at: o.at, metadata: { size: o.bytes.length, mimetype: o.type } }));
    return send(200, rows);
  }
  const bucketOnly = /^\/object\/([^/]+)$/.exec(path);
  if (bucketOnly && req.method === "DELETE") {
    const body = JSON.parse((await readRaw(req)).toString("utf8") || "{}");
    const gone = (body.prefixes ?? []).map((p) => `${bucketOnly[1]}/${p}`).filter((key) => mine(key) && objects.delete(key));
    return send(200, gone.map((key) => ({ name: key.split("/").slice(1).join("/") })));
  }
  const one = /^\/object\/(?:authenticated\/)?([^/]+)\/(.+)$/.exec(path);
  if (!one) return send(404, { statusCode: "404", error: "not_found", message: `non simulé : ${req.method} ${path}` });
  const key = `${one[1]}/${decodeURIComponent(one[2])}`;
  if (!mine(key)) return send(403, { statusCode: "403", error: "Unauthorized", message: "new row violates row-level security policy" });
  if (req.method === "POST" || req.method === "PUT") {
    objects.set(key, { bytes: await readRaw(req), type: String(req.headers["content-type"] ?? "application/octet-stream"), at: new Date().toISOString() });
    return send(200, { Key: key, Id: randomUUID() });
  }
  const o = objects.get(key);
  if (req.method === "GET" && o) { res.writeHead(200, { ...CORS, "content-type": o.type }); return res.end(o.bytes); }
  return send(404, { statusCode: "404", error: "not_found", message: "Object not found" });
}

const batches = new Map(); // id → { meta, lines }
async function model(req, res, path) {
  if (req.method === "POST" && path === "/v1/messages") return json(res, 200, answer(await readBody(req), "direct"));
  if (req.method === "POST" && path === "/v1/messages/batches") {
    const body = await readBody(req);
    const id = `msgbatch_sim_${batches.size + 1}`;
    const lines = (body.requests ?? []).map((r) => ({ custom_id: r.custom_id, result: { type: "succeeded", message: answer(r.params ?? {}, "lot") } }));
    const at = new Date().toISOString();
    const meta = {
      id, type: "message_batch", processing_status: "ended", created_at: at, ended_at: at,
      expires_at: new Date(Date.now() + 864e5).toISOString(), archived_at: null, cancel_initiated_at: null,
      request_counts: { processing: 0, succeeded: lines.length, errored: 0, canceled: 0, expired: 0 },
      results_url: `http://127.0.0.1:${PORT}/anthropic/v1/messages/batches/${id}/results`,
    };
    batches.set(id, { meta, lines });
    return json(res, 200, meta);
  }
  const one = /^\/v1\/messages\/batches\/([^/]+)(\/results)?$/.exec(path);
  const batch = one && batches.get(one[1]);
  if (req.method === "GET" && batch) {
    if (!one[2]) return json(res, 200, batch.meta);
    res.writeHead(200, { "content-type": "application/x-jsonl" });
    return res.end(batch.lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
  }
  return json(res, 404, { type: "error", error: { type: "not_found_error", message: `non simulé : ${req.method} ${path}` } });
}

http
  .createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://sim");
    if (url.pathname === "/__mailbox") return json(res, 200, mailbox);
    if (url.pathname === "/__llm") return json(res, 200, llmCalls);
    if (url.pathname.startsWith("/auth/v1/")) return void auth(req, res, url.pathname.slice("/auth/v1".length), url.searchParams);
    if (url.pathname.startsWith("/anthropic/")) return void model(req, res, url.pathname.slice("/anthropic".length));
    if (url.pathname.startsWith("/storage/v1/")) return void storage(req, res, url.pathname.slice("/storage/v1".length));
    if (url.pathname === "/__trace") {
      // Banc fluidité (scripts/perf/fluidite-bench.sh) : les requêtes PostgREST reçues depuis la dernière remise à zéro.
      const out = [...trace];
      if (url.searchParams.has("reset")) trace.length = 0;
      return json(res, 200, out);
    }
    if (!url.pathname.startsWith("/rest/v1")) { res.writeHead(404); return res.end(); }
    // `query`, `end`, `bytes`, `ms_db` (27/11, perf-donnees) : de quoi compter les vagues et la sur-lecture par écran.
    const entry = TRACE ? { at: Date.now(), method: req.method, path: url.pathname.slice("/rest/v1/".length), query: url.search.slice(0, 400) } : null;
    if (entry) trace.push(entry);
    if (LATENCY_MS > 0) return void setTimeout(() => toRest(req, res, entry), LATENCY_MS);
    toRest(req, res, entry);
  })
  .listen(PORT, "127.0.0.1", () => console.log(`simulation : faux Supabase + faux modèle sur http://127.0.0.1:${PORT}`));

function toRest(req, res, entry = null) {
  const sent = Date.now();
  const upstream = http.request(
    { host: "127.0.0.1", port: UPSTREAM, method: req.method, path: (req.url ?? "").slice("/rest/v1".length) || "/", headers: { ...req.headers, host: `127.0.0.1:${UPSTREAM}` } },
    (up) => {
      res.writeHead(up.statusCode ?? 502, up.headers);
      if (entry) {
        entry.status = up.statusCode;
        entry.bytes = 0;
        up.on("data", (c) => { entry.bytes += c.length; });
        up.on("end", () => { entry.end = Date.now(); entry.ms_db = entry.end - sent; });
      }
      up.pipe(res);
    },
  );
  upstream.on("error", (err) => json(res, 502, { message: `PostgREST injoignable : ${err.message}` }));
  req.pipe(upstream);
}
