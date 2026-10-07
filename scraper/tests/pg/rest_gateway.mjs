// Passerelle LOCALE devant PostgREST : donne à la base de répétition la forme d'un projet
// Supabase, pour que supabase-js et supabase-py s'y branchent tels quels.
//
//   /rest/v1/*      → PostgREST (préfixe retiré)
//   /auth/v1/user   → le compte du jeton présenté (signature HS256 vérifiée)
//
// Jamais la prod : n'écoute que sur 127.0.0.1, secret de test. Lancée par rest.sh.
import { createHmac, timingSafeEqual } from "node:crypto";
import http from "node:http";

const PORT = Number(process.env.KAIRO_REST_PORT ?? 54380);
const UPSTREAM = Number(process.env.KAIRO_POSTGREST_PORT ?? 54381);
const SECRET = process.env.KAIRO_TEST_JWT_SECRET ?? "";
if (SECRET.length < 32) throw new Error("KAIRO_TEST_JWT_SECRET : 32 caractères au moins");

function claimsOf(authorization) {
  const token = (authorization ?? "").replace(/^Bearer\s+/i, "");
  const [head, body, sig] = token.split(".");
  if (!head || !body || !sig) return null;
  const expected = createHmac("sha256", SECRET).update(`${head}.${body}`).digest();
  const given = Buffer.from(sig, "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  return JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
}

http
  .createServer((req, res) => {
    if (req.url?.startsWith("/auth/v1/user")) {
      const claims = claimsOf(req.headers.authorization);
      if (!claims?.sub) {
        res.writeHead(401, { "content-type": "application/json" });
        res.end(JSON.stringify({ code: 401, msg: "invalid JWT" }));
        return;
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          id: claims.sub,
          aud: "authenticated",
          role: claims.role,
          email: claims.email ?? null,
          app_metadata: {},
          user_metadata: {},
          created_at: "2026-01-01T00:00:00Z",
        }),
      );
      return;
    }
    if (!req.url?.startsWith("/rest/v1")) {
      res.writeHead(404).end();
      return;
    }
    const upstream = http.request(
      {
        host: "127.0.0.1",
        port: UPSTREAM,
        method: req.method,
        path: req.url.slice("/rest/v1".length) || "/",
        headers: { ...req.headers, host: `127.0.0.1:${UPSTREAM}` },
      },
      (up) => {
        res.writeHead(up.statusCode ?? 502, up.headers);
        up.pipe(res);
      },
    );
    upstream.on("error", (err) => {
      res.writeHead(502, { "content-type": "application/json" });
      res.end(JSON.stringify({ message: `PostgREST injoignable : ${err.message}` }));
    });
    req.pipe(upstream);
  })
  .listen(PORT, "127.0.0.1");
