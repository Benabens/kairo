#!/usr/bin/env node
/**
 * Sonde SANS JETON du MCP HTTP (phase 9, mcp/docs/conformance.md § 7) : tout ce qui se vérifie
 * de l'extérieur sans compte — santé, métadonnées RFC 9728, défi 401, en-têtes de sécurité, Origin,
 * Host, taille et type du corps, méthodes, `server/discover` anonyme, en-têtes 2026.
 *
 *   node mcp/scripts/public-probe.mjs [--mcp https://mcp.kairocareer.app/mcp]
 *
 * Aucun jeton, aucune clé, aucune donnée de compte : rien n'est écrit. Code de sortie 1 au premier
 * écart (la liste complète est affichée). La sonde AVEC jeton (S3) reste `scripts/oauth-probe.mjs`.
 */
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith("--") ? [...acc, [a.slice(2), all[i + 1]]] : acc), []),
);
const MCP = new URL(args.mcp ?? "https://mcp.kairocareer.app/mcp");
const ORIGIN = `${MCP.protocol}//${MCP.host}`;
const PRM = `${ORIGIN}/.well-known/oauth-protected-resource${MCP.pathname}`;
const MODERN = "2026-07-28";

/** Requête brute (le Host se choisit, ce que `fetch` interdit). */
function send(url, { method = "GET", headers = {}, body } = {}) {
  const u = new URL(url);
  const req = u.protocol === "https:" ? httpsRequest : httpRequest;
  return new Promise((resolve, reject) => {
    const r = req(
      u,
      {
        method,
        headers: { ...(body !== undefined && { "content-length": Buffer.byteLength(body) }), ...headers },
        // TLS sur le vrai nom même quand l'en-tête Host est falsifié (sinon le certificat ne correspond pas).
        servername: u.hostname,
        timeout: 15_000,
      },
      (res) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, text: Buffer.concat(chunks).toString("utf8") }));
      },
    );
    r.on("timeout", () => r.destroy(new Error("délai dépassé")));
    r.on("error", reject);
    if (body !== undefined) r.write(body);
    r.end();
  });
}

const json = (t) => {
  try {
    return JSON.parse(t);
  } catch {
    return null;
  }
};
const rpc = (method, params = {}, id = 1) => JSON.stringify({ jsonrpc: "2.0", id, method, params });
const modernParams = (extra = {}) => ({
  ...extra,
  _meta: { "io.modelcontextprotocol/protocolVersion": MODERN, "io.modelcontextprotocol/clientCapabilities": {} },
});
const POST_JSON = { "content-type": "application/json", accept: "application/json, text/event-stream" };
const modernHeaders = (method, name) => ({
  ...POST_JSON,
  "mcp-protocol-version": MODERN,
  "mcp-method": method,
  ...(name && { "mcp-name": name }),
});

const results = [];
async function check(label, fn) {
  try {
    const why = await fn();
    results.push({ label, ok: !why, why: why || "" });
  } catch (e) {
    results.push({ label, ok: false, why: `exception : ${e.message}` });
  }
}
const expectStatus = (r, s) => (r.status === s ? "" : `statut ${r.status}, attendu ${s}`);

await check("GET /healthz → 200", async () => expectStatus(await send(`${ORIGIN}/healthz`), 200));

await check("PRM RFC 9728 → 200, resource exacte, serveur d'autorisation, CORS *", async () => {
  const r = await send(PRM);
  if (r.status !== 200) return `statut ${r.status}`;
  const doc = json(r.text);
  if (doc?.resource !== MCP.href) return `resource = ${doc?.resource}`;
  if (!Array.isArray(doc.authorization_servers) || doc.authorization_servers.length === 0) return "authorization_servers vide";
  if (!doc.authorization_servers.every((s) => s.startsWith("https://"))) return "serveur d'autorisation non https";
  if (r.headers["access-control-allow-origin"] !== "*") return "Access-Control-Allow-Origin ≠ *";
  return "";
});

await check("PRM sans le chemin → 200", async () => expectStatus(await send(`${ORIGIN}/.well-known/oauth-protected-resource`), 200));

await check("POST initialize sans jeton → 401 + WWW-Authenticate resource_metadata", async () => {
  const r = await send(MCP.href, {
    method: "POST",
    headers: POST_JSON,
    body: rpc("initialize", { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "sonde", version: "1" } }),
  });
  if (r.status !== 401) return `statut ${r.status}`;
  const www = String(r.headers["www-authenticate"] ?? "");
  if (!/^Bearer /.test(www) || !www.includes(`resource_metadata="${PRM}"`)) return `WWW-Authenticate = ${www}`;
  return "";
});

await check("POST avec un jeton bidon → 401 + error=\"invalid_token\"", async () => {
  const r = await send(MCP.href, { method: "POST", headers: { ...POST_JSON, authorization: "Bearer abc.def.ghi" }, body: rpc("tools/list") });
  if (r.status !== 401) return `statut ${r.status}`;
  return /error="invalid_token"/.test(String(r.headers["www-authenticate"] ?? "")) ? "" : "pas de error=\"invalid_token\"";
});

await check("En-têtes de sécurité (nosniff + HSTS) sur une réponse 401", async () => {
  const r = await send(MCP.href, { method: "POST", headers: POST_JSON, body: rpc("tools/list") });
  if (r.headers["x-content-type-options"] !== "nosniff") return "X-Content-Type-Options absent";
  if (!/max-age=\d+/.test(String(r.headers["strict-transport-security"] ?? ""))) return "Strict-Transport-Security absent";
  return "";
});

await check("Le corps du 401 ne dit rien du compte ni du serveur (pas de pile, pas de chemin)", async () => {
  const r = await send(MCP.href, { method: "POST", headers: POST_JSON, body: rpc("tools/list") });
  return /\/app\/|\/Users\/|node_modules|at [A-Za-z]+ \(|stack/i.test(r.text) ? `fuite : ${r.text.slice(0, 120)}` : "";
});

await check("Origin étrangère → 403", async () =>
  expectStatus(await send(MCP.href, { method: "POST", headers: { ...POST_JSON, origin: "https://evil.example" }, body: rpc("tools/list") }), 403),
);

// Derrière Railway, un Host inconnu est refusé par le routeur (404) avant d'atteindre le service ;
// en direct (banc local), c'est le serveur qui répond 403. Les deux = jamais servi.
await check("Host étranger → 403 (serveur) ou 404 (routeur de l'hébergeur)", async () => {
  const r = await send(MCP.href, { method: "POST", headers: { ...POST_JSON, host: "evil.example" }, body: rpc("tools/list") });
  return r.status === 403 || r.status === 404 ? "" : `statut ${r.status}`;
});

await check("Corps > 1 Mo → 413", async () =>
  expectStatus(
    await send(MCP.href, { method: "POST", headers: POST_JSON, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "x", params: { p: "a".repeat(1_100_000) } }) }),
    413,
  ),
);

await check("Corps non JSON (text/plain) → 415", async () =>
  expectStatus(await send(MCP.href, { method: "POST", headers: { "content-type": "text/plain" }, body: "bonjour" }), 415),
);

await check("JSON illisible → 400", async () =>
  expectStatus(await send(MCP.href, { method: "POST", headers: POST_JSON, body: "{pas du json" }), 400),
);

for (const method of ["GET", "DELETE", "PUT"]) {
  await check(`${method} /mcp sans session → 405 Allow: POST`, async () => {
    const r = await send(MCP.href, { method, headers: { accept: "text/event-stream" } });
    if (r.status !== 405) return `statut ${r.status}`;
    return /POST/.test(String(r.headers.allow ?? "")) ? "" : `Allow = ${r.headers.allow}`;
  });
}

await check("2026 server/discover anonyme → 200, versions annoncées", async () => {
  const r = await send(MCP.href, { method: "POST", headers: modernHeaders("server/discover"), body: rpc("server/discover", modernParams()) });
  if (r.status !== 200) return `statut ${r.status}`;
  const body = json(r.text);
  const versions = body?.result?.supportedVersions ?? [];
  return versions.includes(MODERN) && versions.includes("2025-11-25") ? "" : `versions = ${JSON.stringify(versions)}`;
});

await check("2026 tools/list sans jeton → 401", async () =>
  expectStatus(await send(MCP.href, { method: "POST", headers: modernHeaders("tools/list"), body: rpc("tools/list", modernParams()) }), 401),
);

await check("2026 Mcp-Method ≠ corps → 400 -32020 (avant l'authentification)", async () => {
  const r = await send(MCP.href, { method: "POST", headers: modernHeaders("tools/call", "x"), body: rpc("tools/list", modernParams()) });
  if (r.status !== 400) return `statut ${r.status}`;
  return json(r.text)?.error?.code === -32020 ? "" : `code ${json(r.text)?.error?.code}`;
});

await check("2026 _meta sans clientCapabilities → 400 -32602", async () => {
  const body = rpc("server/discover", { _meta: { "io.modelcontextprotocol/protocolVersion": MODERN } });
  const r = await send(MCP.href, { method: "POST", headers: modernHeaders("server/discover"), body });
  if (r.status !== 400) return `statut ${r.status}`;
  return json(r.text)?.error?.code === -32602 ? "" : `code ${json(r.text)?.error?.code}`;
});

await check("2026 version inconnue → 400 -32022", async () => {
  const body = rpc("server/discover", {
    _meta: { "io.modelcontextprotocol/protocolVersion": "2099-01-01", "io.modelcontextprotocol/clientCapabilities": {} },
  });
  const r = await send(MCP.href, { method: "POST", headers: { ...modernHeaders("server/discover"), "mcp-protocol-version": "2099-01-01" }, body });
  if (r.status !== 400) return `statut ${r.status}`;
  return json(r.text)?.error?.code === -32022 ? "" : `code ${json(r.text)?.error?.code}`;
});

const failed = results.filter((r) => !r.ok);
for (const r of results) console.log(`${r.ok ? "OK " : "KO "} ${r.label}${r.ok ? "" : ` — ${r.why}`}`);
console.log(`\n${results.length - failed.length}/${results.length} conformes (${MCP.href})`);
process.exit(failed.length > 0 ? 1 : 0);
