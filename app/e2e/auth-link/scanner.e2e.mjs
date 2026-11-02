// E2E du lien de connexion face à un antivirus de messagerie (docs/lien-scanner/RAPPORT.md).
//
// Lance un faux Supabase (fake-supabase.mjs) et l'app (`next dev`) branchée dessus, puis rejoue :
//   1. un faux scanner (GET simple + navigateur qui exécute la page) ouvre le lien AVANT la personne :
//      aucun jeton consommé ; la personne double-clique ensuite, depuis un autre navigateur, et entre ;
//   2. le même lien rouvert : « déjà été utilisé… », le code s'ouvre ;
//   3. le code à 6 chiffres (faux code refusé, bon code accepté) après le passage du scanner ;
//   4. POST d'un autre site refusé (403), GET de /auth/verify refusé (405), `next` en liste blanche ;
//   5. « Continuer avec Google » pour un compte NEUF : authorize → callback → PKCE → paywall ;
//   6. navigateur intégré (WKWebView) : l'avertissement Google s'affiche, pas dans Safari.
//
//   cd app && PLAYWRIGHT=<chemin>/node_modules/playwright/index.mjs node e2e/auth-link/scanner.e2e.mjs [--shots <dossier>]
//
// Ports : KAIRO_E2E_APP_PORT (3093), KAIRO_E2E_FAKE_PORT (54480) — à vérifier libres avant.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, openSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startFakeSupabase } from "./fake-supabase.mjs";

const { chromium } = await import(process.env.PLAYWRIGHT ?? "playwright");
const APP_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const APP_PORT = Number(process.env.KAIRO_E2E_APP_PORT ?? 3093);
const FAKE_PORT = Number(process.env.KAIRO_E2E_FAKE_PORT ?? 54480);
// `localhost` : l'hôte que `next dev` rend dans request.url (les retours de /auth/callback le suivent).
const APP = `http://localhost:${APP_PORT}`;
const FAKE = `http://127.0.0.1:${FAKE_PORT}`;
const shotsAt = process.argv.indexOf("--shots");
const SHOTS = shotsAt > 0 ? process.argv[shotsAt + 1] : null;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const SCANNER_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 faux-scanner-de-liens";
const WKWEBVIEW_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148";
const SAFARI_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";

const fake = await startFakeSupabase({ port: FAKE_PORT, site: APP });
const log = join(tmpdir(), `kairo-e2e-auth-link-${process.pid}.log`);
const out = openSync(log, "a");
const env = { ...process.env, NODE_ENV: "development", NEXT_TELEMETRY_DISABLED: "1" };
for (const k of Object.keys(env)) if (/^(SENTRY|TURNSTILE|STRIPE|SUPABASE_SERVICE|DEV_SKIP_AUTH)/.test(k)) delete env[k];
Object.assign(env, {
  NEXT_PUBLIC_SUPABASE_URL: FAKE,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "faux-anon",
  NEXT_PUBLIC_SITE_URL: APP,
  KAIRO_SIGNUP_OPEN: "true",
  KAIRO_PAYWALL: "true",
});
const next = spawn(join(APP_DIR, "node_modules", ".bin", "next"), ["dev", "--turbopack", "-p", String(APP_PORT)], {
  cwd: APP_DIR,
  env,
  stdio: ["ignore", out, out],
  detached: true, // son propre groupe : on l'arrête entier (next dev lance un second processus)
});

let failures = 0;
async function step(name, fn) {
  try {
    await fn();
    console.log(`✔ ${name}`);
  } catch (err) {
    failures += 1;
    console.log(`✘ ${name}\n  ${String(err?.stack ?? err).split("\n").slice(0, 4).join("\n  ")}`);
  }
}
const verifies = () => fake.calls.filter((c) => c.kind === "verify");
const lastMail = (to) => [...fake.mailbox].reverse().find((m) => m.to === to);

async function waitForApp() {
  const until = Date.now() + 180_000;
  while (Date.now() < until) {
    try {
      const res = await fetch(`${APP}/login`);
      if (res.ok) return;
    } catch {
      /* pas encore prêt */
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`l'app ne répond pas (journal : ${log})`);
}

async function requestLink(page, email, search = "") {
  await page.goto(`${APP}/login${search}`);
  await page.fill("#email", email);
  await page.getByRole("button", { name: "Recevoir un lien et un code" }).click();
  await page.getByRole("status").filter({ hasText: "C'est envoyé" }).waitFor({ timeout: 30_000 });
  const mail = lastMail(email);
  assert.ok(mail, "aucun e-mail dans la boîte du faux Supabase");
  return mail;
}

async function otpDirect(email) {
  await fetch(`${FAKE}/auth/v1/otp`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email }) });
  return lastMail(email);
}

try {
  await waitForApp();
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  const fresh = (opts = {}) => browser.newContext({ locale: "fr-FR", ...opts });

  let first;
  await step("1. le scanner ouvre le lien avant la personne : rien n'est consommé ; la personne entre ensuite", async () => {
    const asker = await (await fresh()).newPage();
    first = await requestLink(asker, "lien@example.test", "?utm_source=e2e");
    // Scanner sans navigateur : suit le lien et ses redirections.
    const res = await fetch(first.link, { headers: { "user-agent": SCANNER_UA } });
    assert.equal(res.status, 200);
    assert.match(await res.text(), /Se connecter à Kairo/);
    // Scanner « bac à sable » : un vrai navigateur qui exécute la page, sans cliquer.
    const sandbox = await (await fresh({ userAgent: SCANNER_UA })).newPage();
    await sandbox.goto(first.link, { waitUntil: "networkidle" });
    assert.equal(verifies().length, 0, "un GET a consommé le jeton");
    // La personne, depuis un autre navigateur que celui qui a demandé le lien.
    const ctx = await fresh();
    const page = await ctx.newPage();
    await page.goto(first.link);
    if (SHOTS) await page.screenshot({ path: join(SHOTS, "confirm-1440-sombre.png") });
    // Double clic : un seul POST part (confirm-form.tsx), sinon le second dirait « déjà utilisé ».
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: "Se connecter" }).dblclick();
    await page.waitForURL(/\/abonnement/, { timeout: 60_000 });
    const v = verifies();
    assert.equal(v.length, 1);
    assert.deepEqual([v[0].via, v[0].ok], ["token_hash", true]);
    assert.ok((await ctx.cookies()).some((c) => c.name.startsWith("sb-") && c.name.includes("auth-token")), "pas de cookie de session");
    assert.ok(fake.calls.some((c) => c.kind === "attribution"), "source de l'inscription non enregistrée");
  });

  await step("2. le même lien rouvert : « déjà été utilisé… », le code est ouvert", async () => {
    const page = await (await fresh()).newPage();
    await page.goto(first.link);
    await page.getByRole("button", { name: "Se connecter" }).click();
    await page.waitForURL(/\/login\?error=used/);
    await page.getByText("Ce lien a déjà été utilisé (souvent par l'antivirus de ta messagerie)").waitFor();
    assert.ok(await page.locator("#code").isVisible(), "le champ du code n'est pas ouvert");
  });

  await step("3. le code à 6 chiffres après le passage du scanner : faux code refusé, bon code accepté", async () => {
    const ctx = await fresh({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    const page = await ctx.newPage();
    const mail = await requestLink(page, "code@example.test");
    await fetch(mail.link, { headers: { "user-agent": SCANNER_UA } });
    if (SHOTS) await page.screenshot({ path: join(SHOTS, "login-code-390-sombre.png") });
    await page.fill("#code", mail.code === "000000" ? "111111" : "000000");
    await page.getByRole("button", { name: "Se connecter avec le code" }).click();
    await page.getByText("Code incorrect ou expiré").waitFor({ timeout: 30_000 });
    await page.fill("#code", `${mail.code.slice(0, 3)} ${mail.code.slice(3)}`);
    await page.getByRole("button", { name: "Se connecter avec le code" }).click();
    await page.waitForURL(/\/abonnement/, { timeout: 60_000 });
    const ok = verifies().filter((c) => c.via === "code");
    assert.deepEqual(ok.map((c) => c.ok), [false, true]);
  });

  await step("4. POST d'un autre site refusé, GET refusé, next en liste blanche", async () => {
    const mail = await otpDirect("csrf@example.test");
    const hash = new URL(mail.link).searchParams.get("token_hash");
    const before = verifies().length;
    const post = (origin, body) =>
      fetch(`${APP}/auth/verify`, { method: "POST", redirect: "manual", headers: { origin, "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(body) });
    assert.equal((await post("https://evil.example", { token_hash: hash, type: "email" })).status, 403);
    assert.equal(verifies().length, before, "un POST d'un autre site a touché au jeton");
    assert.equal((await fetch(`${APP}/auth/verify`, { redirect: "manual" })).status, 405);
    const evil = await post(APP, { token_hash: hash, type: "email", next: "//evil.example/x" });
    assert.equal(evil.status, 303);
    assert.equal(evil.headers.get("location"), "/");
    const other = await otpDirect("next@example.test");
    const ok = await post(APP, { token_hash: new URL(other.link).searchParams.get("token_hash"), type: "email", next: "/offres/42" });
    assert.equal(ok.headers.get("location"), "/offres/42");
  });

  await step("5. Google, compte NEUF : authorize → callback → PKCE → accueil → paywall", async () => {
    const ctx = await fresh();
    const page = await ctx.newPage();
    await page.goto(`${APP}/login?utm_source=google-e2e`);
    const attributions = fake.calls.filter((c) => c.kind === "attribution").length;
    await page.getByRole("button", { name: "Continuer avec Google" }).click();
    await page.waitForURL(/\/abonnement/, { timeout: 60_000 });
    const authorize = fake.calls.filter((c) => c.kind === "authorize").at(-1);
    assert.equal(authorize?.redirect, `${APP}/auth/callback`);
    assert.ok(fake.calls.some((c) => c.kind === "callback" && c.ok));
    const pkce = fake.calls.filter((c) => c.kind === "pkce").at(-1);
    assert.deepEqual([pkce?.ok, pkce?.verifier], [true, true], "échange PKCE refusé : cookie du code verifier perdu ?");
    assert.equal(fake.calls.filter((c) => c.kind === "attribution").length, attributions + 1);
  });

  await step("6. navigateur intégré : l'avertissement Google s'affiche (pas dans Safari)", async () => {
    const inApp = await (await fresh({ userAgent: WKWEBVIEW_UA, viewport: { width: 390, height: 844 } })).newPage();
    await inApp.goto(`${APP}/login`);
    await inApp.getByText("navigateur intégré d'une application").waitFor();
    if (SHOTS) await inApp.screenshot({ path: join(SHOTS, "login-integre-390-sombre.png") });
    const safari = await (await fresh({ userAgent: SAFARI_UA })).newPage();
    await safari.goto(`${APP}/login`);
    assert.equal(await safari.getByText("navigateur intégré").count(), 0);
  });

  await step("7. lien vide ou erreur de Supabase dans l'adresse : /login avec le bon message", async () => {
    const page = await (await fresh()).newPage();
    await page.goto(`${APP}/auth/confirm`);
    await page.waitForURL(/\/login\?error=invalid/);
    await page.goto(`${APP}/auth/confirm?error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid`);
    await page.waitForURL(/\/login\?error=used/);
    if (SHOTS) {
      await page.goto(`${APP}/login?error=used&theme=light`);
      await page.screenshot({ path: join(SHOTS, "login-deja-utilise-1440-clair.png") });
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(`${first.link}&theme=light`);
      await page.screenshot({ path: join(SHOTS, "confirm-390-clair.png") });
    }
  });

  await browser.close();
} finally {
  try {
    process.kill(-next.pid, "SIGTERM");
  } catch {
    /* déjà arrêté */
  }
  fake.server.close();
}
console.log(failures ? `\n${failures} échec(s) — journal de l'app : ${log}` : "\nTout passe.");
process.exit(failures ? 1 : 0);

