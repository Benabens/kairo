#!/usr/bin/env node
// Une seule fois : relie le dépôt GitHub au Chrome Web Store pour que chaque version de l'extension
// se publie toute seule (workflow .github/workflows/extension-publish.yml).
//
// Usage (Ben, dans le Terminal) :  node extension/scripts/setup-cws-secrets.mjs
// - demande l'ID client et le secret du client OAuth « Application de bureau » (saisie masquée pour le secret) ;
// - ouvre la page de consentement Google (compte qui publie l'extension) et récupère le jeton sur 127.0.0.1 ;
// - pose les 5 secrets GitHub avec `gh secret set` ; rien n'est écrit sur le disque ni affiché.
import http from "node:http";
import { spawn, spawnSync } from "node:child_process";
import readline from "node:readline";

const REPO = "Benabens/kairo";
const PUBLISHER_ID = "8cb67ec2-1c9e-4d02-a945-bd082b9d7b3a";
const ITEM_ID = "kmkgkkdmdlbllndldjffanpogfcpemco";
const SCOPE = "https://www.googleapis.com/auth/chromewebstore";

function ask(q, hidden = false) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) rl._writeToOutput = (s) => { if (s.startsWith(q)) rl.output.write(q); };
    rl.question(q, (a) => { rl.close(); if (hidden) process.stdout.write("\n"); resolve(a.trim()); });
  });
}

function setSecret(name, value) {
  const r = spawnSync("gh", ["secret", "set", name, "--repo", REPO], { input: value, stdio: ["pipe", "ignore", "inherit"] });
  if (r.status !== 0) throw new Error(`gh secret set ${name} a échoué`);
  console.log(`  ✓ ${name}`);
}

const clientId = await ask("ID client OAuth (…apps.googleusercontent.com) : ");
const clientSecret = await ask("Secret du client (masqué, colle puis Entrée) : ", true);
if (!clientId || !clientSecret) { console.error("ID ou secret vide : arrêt."); process.exit(1); }

let redirect = "";
const code = await new Promise((resolve, reject) => {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    const c = url.searchParams.get("code"); const err = url.searchParams.get("error");
    if (!c && !err) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(c ? "<p>Kairo : c'est bon, tu peux fermer cet onglet.</p>" : `<p>Refusé : ${err}</p>`);
    server.close(); c ? resolve(c) : reject(new Error(err));
  });
  server.listen(0, "127.0.0.1", () => {
    redirect = `http://127.0.0.1:${server.address().port}`;
    const auth = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    auth.search = new URLSearchParams({ client_id: clientId, redirect_uri: redirect, response_type: "code",
      scope: SCOPE, access_type: "offline", prompt: "consent" }).toString();
    console.log("\nOuverture de la page Google… choisis le compte qui publie l'extension, puis « Autoriser ».");
    spawn("open", [auth.toString()], { stdio: "ignore", detached: true }).unref();
  });
  setTimeout(() => reject(new Error("délai dépassé (5 min)")), 300_000).unref();
});

const tok = await fetch("https://oauth2.googleapis.com/token", { method: "POST",
  headers: { "content-type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams({ code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirect,
    grant_type: "authorization_code" }) }).then((r) => r.json());
if (!tok.refresh_token) { console.error("Pas de jeton de rafraîchissement :", tok.error || "réponse inattendue"); process.exit(1); }

const st = await fetch(`https://chromewebstore.googleapis.com/v2/publishers/${PUBLISHER_ID}/items/${ITEM_ID}:fetchStatus`,
  { headers: { authorization: `Bearer ${tok.access_token}` } });
console.log(st.ok ? "\nAccès au Web Store vérifié (fiche Kairo lue)." : `\n⚠️ Lecture de la fiche : HTTP ${st.status} (secrets posés quand même).`);

console.log("\nSecrets GitHub :");
setSecret("CWS_CLIENT_ID", clientId);
setSecret("CWS_CLIENT_SECRET", clientSecret);
setSecret("CWS_REFRESH_TOKEN", tok.refresh_token);
setSecret("CWS_PUBLISHER_ID", PUBLISHER_ID);
setSecret("CWS_EXTENSION_ID", ITEM_ID);
console.log("\nFini. Les prochaines versions partent toutes seules (étiquette extension-vX.Y.Z ou « Run workflow »).");
