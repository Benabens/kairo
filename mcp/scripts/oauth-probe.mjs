#!/usr/bin/env node
/**
 * Sonde de bout en bout du MCP HTTP public (mcp/docs/mise-en-service.md § 7) — à lancer par Ben,
 * sur SON Mac, une fois le serveur OAuth, le hook (migration 187) et le service en place.
 *
 *   node mcp/scripts/oauth-probe.mjs \
 *     --supabase https://ealoldcwufvzytyhonpi.supabase.co \
 *     --anon <clé anon / publishable de l'app> \
 *     --mcp https://mcp.kairocareer.app/mcp
 *
 * Ce qu'elle fait : enregistre un client de test (DCR, nom « Kairo sonde S3 »), ouvre le flux
 * code + PKCE (l'adresse s'affiche : l'ouvrir, se connecter, « Autoriser »), échange le code sur
 * 127.0.0.1:8766, puis vérifie S3 avec le jeton obtenu :
 *   1. le jeton porte `role: kairo_mcp` et un `client_id` (hook appliqué) ;
 *   2. PostgREST en direct (clé anon + jeton) : REFUSÉ ; 2 bis. même chose avec le jeton RENOUVELÉ ;
 *   3. Storage en direct : rien de lisible ;
 *   4. le serveur MCP : `tools/list` accepté ;
 *   5. Auth en direct (`GET /auth/v1/user`) : statut RAPPORTÉ (hors de portée de la base, voir s3.md § 5).
 * Le jeton n'est JAMAIS affiché ni écrit. À la fin : révoquer « Kairo sonde S3 » dans Réglages ›
 * Applications connectées.
 *
 * Préréglages `--as chatgpt` / `--as claude` (16/11, mcp/docs/clients.md) : la sonde s'enregistre
 * comme le ferait ce client — même adresse de retour publiée (en plus de 127.0.0.1, seule à servir
 * ici), mêmes portées (ChatGPT : `openid email profile`, ce qu'il demande quand le serveur OAuth les
 * annonce), puis vérifie ce que ce client exige du serveur OAuth (PKCE S256, `iss` RFC 9207 ou non,
 * CIMD ou DCR) et que le jeton obtenu reste restreint (`kairo_mcp`) avec ces portées.
 */
import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith("--") ? [...acc, [a.slice(2), all[i + 1]]] : acc), []),
);
const SUPABASE = (args.supabase ?? "").replace(/\/+$/, "");
const ANON = args.anon ?? "";
const MCP = args.mcp ?? "https://mcp.kairocareer.app/mcp";
if (!SUPABASE || !ANON) {
  console.error("usage : node mcp/scripts/oauth-probe.mjs --supabase https://<ref>.supabase.co --anon <clé anon> [--mcp <url>]");
  process.exit(2);
}
if (ANON.startsWith("sb_secret_") || /service_role/.test(Buffer.from(ANON.split(".")[1] ?? "", "base64url").toString())) {
  console.error("Clé secrète refusée : la sonde n'utilise que la clé anon.");
  process.exit(2);
}

const PORT = 8766;
const REDIRECT = `http://127.0.0.1:${PORT}/callback`;

// Ce que publie chaque client à l'enregistrement (DCR) : adresse de retour et portées.
const PRESETS = {
  sonde: { name: "Kairo sonde S3", redirects: [], scope: null },
  // developers.openai.com/apps-sdk/build/auth (16/11) : sans `iss` RFC 9207 chez le serveur OAuth,
  // ChatGPT s'enregistre avec https://chatgpt.com/connector/oauth/{callback_id} ; avec, l'adresse
  // stable https://chatgpt.com/connector_platform_oauth_redirect. Portées OIDC demandées par défaut.
  chatgpt: {
    name: "Kairo sonde S3 (comme ChatGPT)",
    redirects: ["https://chatgpt.com/connector/oauth/kairo-sonde", "https://chatgpt.com/connector_platform_oauth_redirect"],
    scope: "openid email profile",
  },
  claude: { name: "Kairo sonde S3 (comme Claude)", redirects: ["https://claude.ai/api/mcp/auth_callback"], scope: null },
};
const AS = args.as ?? "sonde";
const preset = PRESETS[AS];
if (!preset) {
  console.error(`--as ${AS} inconnu : ${Object.keys(PRESETS).join(", ")}`);
  process.exit(2);
}
console.log(`Préréglage : ${AS}${preset.scope ? ` (portées « ${preset.scope} »)` : ""}`);
const b64url = (b) => Buffer.from(b).toString("base64url");
const results = [];
const check = (ok, label, detail = "") => {
  results.push(ok);
  console.log(`${ok ? "OK   " : "ÉCHEC"} ${label}${detail ? ` — ${detail}` : ""}`);
};

// Découverte RFC 8414 (chemin inséré, comme la publie Supabase).
const issuer = `${SUPABASE}/auth/v1`;
const meta = await (await fetch(`${SUPABASE}/.well-known/oauth-authorization-server/auth/v1`)).json();
check(meta.issuer === issuer, "découverte du serveur OAuth", meta.issuer ?? "absente");
if (!meta.registration_endpoint) {
  console.error("Pas d'enregistrement dynamique (DCR) : activer « Dynamic Client Registration » ou créer le client à la main.");
  process.exit(1);
}
check((meta.code_challenge_methods_supported ?? []).includes("S256"), "PKCE S256 annoncé (Claude et ChatGPT l'exigent)");
// Rapportés, pas des échecs : ChatGPT s'en accommode (DCR, adresse de retour par connecteur).
console.log(`INFO  RFC 9207 (iss dans la réponse) : ${meta.authorization_response_iss_parameter_supported === true ? "oui" : "non annoncé"}`);
console.log(`INFO  CIMD (client_id = URL de métadonnées) : ${meta.client_id_metadata_document_supported === true ? "oui" : "non annoncé → DCR"}`);
if (preset.scope) {
  const missing = preset.scope.split(" ").filter((s) => !(meta.scopes_supported ?? []).includes(s));
  check(missing.length === 0, `portées demandées par ${AS} annoncées`, missing.length ? `absentes : ${missing.join(" ")}` : "");
}

const reg = await fetch(meta.registration_endpoint, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({
    client_name: preset.name,
    redirect_uris: [...preset.redirects, REDIRECT],
    token_endpoint_auth_method: "none",
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    ...(preset.scope && { scope: preset.scope }),
  }),
});
const client = await reg.json();
check(reg.ok && typeof client.client_id === "string", "client de test enregistré (DCR)", reg.ok ? "" : JSON.stringify(client).slice(0, 200));
if (!client.client_id) process.exit(1);
for (const r of preset.redirects) {
  check((client.redirect_uris ?? []).includes(r), `adresse de retour ${AS} acceptée`, r);
}

const verifier = b64url(randomBytes(32));
const challenge = b64url(createHash("sha256").update(verifier).digest());
const state = b64url(randomBytes(16));
const authUrl = new URL(meta.authorization_endpoint);
for (const [k, v] of Object.entries({
  response_type: "code",
  client_id: client.client_id,
  redirect_uri: REDIRECT,
  code_challenge: challenge,
  code_challenge_method: "S256",
  state,
  resource: MCP,
  ...(preset.scope && { scope: preset.scope }),
})) {
  authUrl.searchParams.set(k, v);
}
console.log(`\nOuvre cette adresse, connecte-toi, puis « Autoriser l'accès » :\n${authUrl.href}\n`);

const code = await new Promise((resolve, reject) => {
  const srv = createServer((req, res) => {
    const u = new URL(req.url ?? "/", REDIRECT);
    if (u.pathname !== "/callback") return res.writeHead(404).end();
    res.writeHead(200, { "content-type": "text/plain; charset=utf-8" }).end("Sonde Kairo : tu peux fermer cet onglet.");
    srv.close();
    if (u.searchParams.get("state") !== state) return reject(new Error("state différent"));
    if (u.searchParams.get("error")) return reject(new Error(`refus : ${u.searchParams.get("error")}`));
    const iss = u.searchParams.get("iss");
    console.log(`INFO  iss dans la réponse d'autorisation : ${iss === null ? "absent" : iss === meta.issuer ? "présent, exact" : `INATTENDU (${iss})`}`);
    resolve(u.searchParams.get("code"));
  }).listen(PORT, "127.0.0.1");
  setTimeout(() => {
    srv.close();
    reject(new Error("pas de retour en 5 min"));
  }, 300_000).unref();
});

const tok = await fetch(meta.token_endpoint, {
  method: "POST",
  headers: { "content-type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: REDIRECT, client_id: client.client_id, code_verifier: verifier, resource: MCP }),
});
const tokens = await tok.json();
check(tok.ok && typeof tokens.access_token === "string", "code échangé contre un jeton", tok.ok ? "" : String(tokens.error ?? tok.status));
if (!tokens.access_token) process.exit(1);
const access = tokens.access_token;
const claims = JSON.parse(Buffer.from(access.split(".")[1], "base64url").toString());

// 1. Hook appliqué.
check(claims.role === "kairo_mcp", "1. jeton restreint (role kairo_mcp)", `role = ${claims.role}`);
check(typeof claims.client_id === "string" && claims.client_id.length > 0, "1. client_id présent dans le jeton");
const aud = [claims.aud].flat().filter(Boolean);
console.log(`INFO  aud du jeton : ${aud.length ? aud.join(", ") : "absent"} (ressource ${aud.includes(MCP) ? "posée" : "non posée → liaison par client_id, KAIRO_MCP_AUDIENCE=client-id"})`);
if (preset.scope) {
  const granted = String(tokens.scope ?? claims.scope ?? "").split(/\s+/).filter(Boolean);
  console.log(`INFO  portées accordées : ${granted.join(" ") || "non dites"}`);
}

// 2. PostgREST en direct : refusé (pre-request, 42501 → 401/403).
const rest = await fetch(`${SUPABASE}/rest/v1/application?select=id&limit=1`, { headers: { apikey: ANON, authorization: `Bearer ${access}` } });
const restBody = await rest.text();
check(rest.status === 401 || rest.status === 403, "2. PostgREST en direct refusé", `HTTP ${rest.status} ${restBody.slice(0, 120)}`);
const rpc = await fetch(`${SUPABASE}/rest/v1/rpc/kairo_has_access`, {
  method: "POST",
  headers: { apikey: ANON, authorization: `Bearer ${access}`, "content-type": "application/json" },
  body: "{}",
});
check(rpc.status === 401 || rpc.status === 403, "2. RPC en direct refusée", `HTTP ${rpc.status}`);

// 2 bis. Jeton RENOUVELÉ (refresh_token) : le hook doit le restreindre aussi. S'il ressortait
// `authenticated` sans `client_id`, le pre-request ne pourrait plus le reconnaître (répétition du 27/10).
if (typeof tokens.refresh_token === "string") {
  const ref = await fetch(meta.token_endpoint, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: tokens.refresh_token, client_id: client.client_id }),
  });
  const refreshed = await ref.json();
  check(ref.ok && typeof refreshed.access_token === "string", "2 bis. jeton renouvelé", ref.ok ? "" : String(refreshed.error ?? ref.status));
  if (typeof refreshed.access_token === "string") {
    const rc = JSON.parse(Buffer.from(refreshed.access_token.split(".")[1], "base64url").toString());
    check(rc.role === "kairo_mcp", "2 bis. jeton renouvelé restreint (role kairo_mcp)", `role = ${rc.role}`);
    check(typeof rc.client_id === "string" && rc.client_id.length > 0, "2 bis. client_id présent dans le jeton renouvelé");
    const r2 = await fetch(`${SUPABASE}/rest/v1/application?select=id&limit=1`, {
      headers: { apikey: ANON, authorization: `Bearer ${refreshed.access_token}` },
    });
    check(r2.status === 401 || r2.status === 403, "2 bis. PostgREST en direct refusé (jeton renouvelé)", `HTTP ${r2.status}`);
  }
} else {
  check(false, "2 bis. jeton renouvelé", "pas de refresh_token rendu : le renouvellement n'a pas pu être vérifié");
}

// 3. Storage en direct : rien de lisible.
const st = await fetch(`${SUPABASE}/storage/v1/object/list/apply-documents`, {
  method: "POST",
  headers: { apikey: ANON, authorization: `Bearer ${access}`, "content-type": "application/json" },
  body: JSON.stringify({ prefix: claims.sub, limit: 5 }),
});
const stBody = await st.text();
let stEmpty = false;
try {
  const parsed = JSON.parse(stBody);
  stEmpty = Array.isArray(parsed) && parsed.length === 0;
} catch {}
check(!st.ok || stEmpty, "3. Storage en direct : rien de lisible", `HTTP ${st.status}${stEmpty ? " (liste vide)" : ""}`);

// 4. Le serveur MCP accepte le jeton.
const init = await fetch(MCP, {
  method: "POST",
  headers: { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: `Bearer ${access}` },
  body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "kairo-sonde", version: "0" } } }),
});
check(init.ok, "4. serveur MCP : initialize accepté", `HTTP ${init.status}`);
const session = init.headers.get("mcp-session-id");
if (init.ok && session) {
  const list = await fetch(MCP, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      authorization: `Bearer ${access}`,
      "mcp-session-id": session,
      "mcp-protocol-version": "2025-11-25",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }),
  });
  const text = await list.text();
  check(list.ok && text.includes("meilleures_offres"), "4. serveur MCP : tools/list", `HTTP ${list.status}`);
}

// 5. Auth en direct : rapporté (voir s3.md § 5), pas un échec de la sonde.
const user = await fetch(`${SUPABASE}/auth/v1/user`, { headers: { apikey: ANON, authorization: `Bearer ${access}` } });
console.log(`INFO  5. GET /auth/v1/user avec le jeton OAuth : HTTP ${user.status} (à reporter dans SECURITY-REVIEW.md)`);
// 5 bis. ÉCRIRE sur le compte Auth (adresse, mot de passe) avec le jeton OAuth = prise de compte
// possible par un client consenti. Corps sans effet (aucune métadonnée changée) ; un 2xx = ÉCHEC.
const put = await fetch(`${SUPABASE}/auth/v1/user`, {
  method: "PUT",
  headers: { apikey: ANON, authorization: `Bearer ${access}`, "content-type": "application/json" },
  body: JSON.stringify({ data: {} }),
});
check(!put.ok, "5 bis. PUT /auth/v1/user refusé au jeton OAuth (pas de changement d'adresse ou de mot de passe)", `HTTP ${put.status}`);

console.log(`\n${results.every(Boolean) ? `S3 FERMÉ en production (préréglage ${AS})` : "S3 NON VÉRIFIÉ : voir les ÉCHEC ci-dessus"}. Révoque « ${preset.name} » dans Réglages › Applications connectées.`);
process.exit(results.every(Boolean) ? 0 : 1);
