// Faux Supabase Auth pour l'e2e du lien de connexion (docs/lien-scanner/RAPPORT.md) — jamais la prod.
//
// Ce qu'un vrai parcours traverse, sans base ni réseau extérieur :
//   /auth/v1/otp              « envoi » : un code à 6 chiffres et son empreinte (comme GoTrue :
//                             sha224(adresse + code), `pkce_` devant en flux PKCE), dans /__mailbox
//   /auth/v1/verify           lien (token_hash) OU code (email + token) : usage UNIQUE, les deux
//                             formes sont la même clé (l'une consommée, l'autre aussi)
//   /auth/v1/authorize        « Continuer avec Google » : redirect_to contrôlé contre la liste
//                             autorisée (sinon Site URL, comme Supabase), puis /callback → code
//   /auth/v1/token            pkce (vérifie code_verifier contre code_challenge), refresh_token
//   /auth/v1/user, /logout, /settings, /.well-known/jwks.json
//   /rest/v1/rpc/kairo_has_access → false (paywall), record_signup_attribution enregistré
//   /__calls, /__mailbox      ce que le test relit
import { createHash, randomBytes, randomInt, randomUUID } from "node:crypto";
import http from "node:http";

const b64 = (v) => Buffer.from(v).toString("base64url");

export function startFakeSupabase({ port, site, allow = [`${site}/auth/confirm`, `${site}/auth/callback`] }) {
  const users = new Map(); // email → user
  const otps = new Map(); // email → { token, hash }
  const flows = new Map(); // state → { redirect, challenge }
  const codes = new Map(); // auth code → { email, challenge }
  const refresh = new Map(); // refresh token → email
  const calls = [];
  const mailbox = [];
  let googleSeq = 0;

  function userOf(email, meta = {}) {
    let u = users.get(email);
    if (!u) {
      u = { id: randomUUID(), aud: "authenticated", role: "authenticated", email, email_confirmed_at: null, app_metadata: { provider: "email" }, user_metadata: meta, created_at: new Date().toISOString() };
      users.set(email, u);
    }
    return u;
  }
  function session(u) {
    const now = Math.floor(Date.now() / 1000);
    const token = randomBytes(18).toString("base64url");
    refresh.set(token, u.email);
    const access = `${b64(JSON.stringify({ alg: "HS256", typ: "JWT" }))}.${b64(JSON.stringify({ sub: u.id, email: u.email, role: "authenticated", aud: "authenticated", iat: now, exp: now + 3600, session_id: randomUUID() }))}.c2ln`;
    return { access_token: access, token_type: "bearer", expires_in: 3600, expires_at: now + 3600, refresh_token: token, user: u };
  }
  const json = (res, status, body) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(body === undefined ? "" : JSON.stringify(body));
  };
  const redirect = (res, to) => {
    res.writeHead(302, { location: to });
    res.end();
  };
  const readBody = (req) =>
    new Promise((resolve) => {
      let raw = "";
      req.on("data", (c) => (raw += c));
      req.on("end", () => {
        try {
          resolve(raw ? JSON.parse(raw) : {});
        } catch {
          resolve({});
        }
      });
    });
  const allowed = (to) => (to && allow.includes(to.split("?")[0]) ? to : site);

  async function auth(req, res, path, q) {
    if (path === "/settings") return json(res, 200, { external: { email: true, google: true }, disable_signup: false });
    if (path === "/.well-known/jwks.json") return json(res, 200, { keys: [] });
    if (path === "/user") {
      const [, body] = (req.headers.authorization ?? "").replace(/^Bearer\s+/i, "").split(".");
      const claims = body ? JSON.parse(Buffer.from(body, "base64url").toString("utf8")) : null;
      const u = claims && users.get(claims.email);
      return u ? json(res, 200, u) : json(res, 401, { code: 401, error_code: "bad_jwt", msg: "invalid JWT" });
    }
    if (path === "/logout") {
      res.writeHead(204);
      return res.end();
    }
    if (path === "/authorize") {
      calls.push({ kind: "authorize", provider: q.get("provider"), redirect: q.get("redirect_to") });
      if (q.get("provider") !== "google") return json(res, 400, { msg: "Unsupported provider" });
      const state = randomBytes(8).toString("hex");
      flows.set(state, { redirect: allowed(q.get("redirect_to")), challenge: q.get("code_challenge") });
      // Google « accepte » tout de suite : la personne revient sur le /callback de Supabase.
      return redirect(res, `/auth/v1/callback?state=${state}`);
    }
    if (path === "/callback") {
      const flow = flows.get(q.get("state") ?? "");
      calls.push({ kind: "callback", ok: Boolean(flow) });
      if (!flow) return json(res, 400, { msg: "bad state" });
      flows.delete(q.get("state"));
      const email = `google-${++googleSeq}@example.test`;
      const u = userOf(email);
      u.app_metadata = { provider: "google" };
      u.email_confirmed_at = new Date().toISOString();
      const code = randomUUID();
      codes.set(code, { email, challenge: flow.challenge });
      return redirect(res, `${flow.redirect}${flow.redirect.includes("?") ? "&" : "?"}code=${code}`);
    }
    const body = await readBody(req);
    if (path === "/otp") {
      const email = String(body.email ?? "").trim().toLowerCase();
      if (!users.has(email) && body.create_user === false) return json(res, 422, { code: 422, error_code: "otp_disabled", msg: "Signups not allowed for otp" });
      userOf(email, body.data ?? {});
      const token = String(randomInt(0, 1_000_000)).padStart(6, "0");
      const hash = `${body.code_challenge ? "pkce_" : ""}${createHash("sha224").update(email + token).digest("hex")}`;
      otps.set(email, { token, hash }); // un nouvel envoi remplace le précédent, comme GoTrue
      mailbox.push({ to: email, link: `${site}/auth/confirm?token_hash=${hash}&type=email`, code: token, redirect: q.get("redirect_to") });
      calls.push({ kind: "otp", email });
      return json(res, 200, {});
    }
    if (path === "/verify") {
      const byHash = body.token_hash ? [...otps.entries()].find(([, o]) => o.hash === body.token_hash) : null;
      const email = byHash ? byHash[0] : String(body.email ?? "").trim().toLowerCase();
      const otp = otps.get(email);
      const ok = Boolean(otp) && (byHash ? true : otp.token === String(body.token ?? ""));
      calls.push({ kind: "verify", via: body.token_hash ? "token_hash" : "code", type: body.type, ok, ua: req.headers["user-agent"] ?? "" });
      if (!ok) return json(res, 403, { code: 403, error_code: "otp_expired", msg: "Email link is invalid or has expired" });
      otps.delete(email); // usage unique : le lien et le code meurent ensemble
      const u = users.get(email);
      u.email_confirmed_at ??= new Date().toISOString();
      return json(res, 200, session(u));
    }
    if (path === "/token" && q.get("grant_type") === "pkce") {
      const flow = codes.get(String(body.auth_code ?? ""));
      const ok = Boolean(flow) && createHash("sha256").update(String(body.code_verifier ?? "")).digest("base64url") === flow.challenge;
      calls.push({ kind: "pkce", ok, verifier: Boolean(body.code_verifier) });
      if (!ok) return json(res, 400, { code: 400, error_code: "bad_code_verifier", msg: "code challenge does not match previously saved code verifier" });
      codes.delete(body.auth_code);
      return json(res, 200, session(users.get(flow.email)));
    }
    if (path === "/token" && q.get("grant_type") === "refresh_token") {
      const email = refresh.get(String(body.refresh_token ?? ""));
      if (!email) return json(res, 400, { code: 400, error_code: "refresh_token_not_found", msg: "Invalid Refresh Token" });
      return json(res, 200, session(users.get(email)));
    }
    return json(res, 404, { msg: `auth ${path} non simulé` });
  }

  async function rest(req, res, path) {
    if (path === "/rpc/kairo_has_access") return json(res, 200, false);
    if (path === "/rpc/record_signup_attribution") {
      calls.push({ kind: "attribution", args: await readBody(req) });
      res.writeHead(204);
      return res.end();
    }
    if (path.startsWith("/rpc/")) return json(res, 200, null);
    res.writeHead(200, { "content-type": "application/json", "content-range": "*/0" });
    return res.end(req.method === "HEAD" ? "" : "[]");
  }

  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://fake");
    if (url.pathname === "/__calls") return json(res, 200, calls);
    if (url.pathname === "/__mailbox") return json(res, 200, mailbox);
    if (url.pathname.startsWith("/auth/v1/")) return void auth(req, res, url.pathname.slice("/auth/v1".length), url.searchParams);
    if (url.pathname.startsWith("/rest/v1/")) return void rest(req, res, url.pathname.slice("/rest/v1".length));
    return json(res, 404, { msg: "non simulé" });
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve({ server, calls, mailbox })));
}
