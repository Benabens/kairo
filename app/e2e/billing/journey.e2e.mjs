// E2E du parcours payant complet (docs/BILLING.md § E2E du parcours payant).
//
// Rejoue, contre la base de STAGING (zuhndkoyaukaycmezzir) uniquement :
//   1. inscription : lien magique admin (auth.admin.generateLink, AUCUN e-mail envoyé) →
//      /auth/confirm → bouton → connecté ;
//   2. onboarding : /bienvenue exige un abonnement en cours (lib/paywall.ts) — sans lui, il
//      renvoie vers /abonnement ; c'est aussi la preuve du paywall sur l'accueil ;
//   3. paywall : une page protégée (/inbox) renvoie vers /abonnement, qui affiche les deux
//      formules (Pro 9 €/mois, 79 €/an — lib/plans.ts) ;
//   4. paiement Stripe de test : Checkout Session hébergée (carte 4242 4242 4242 4242), retour
//      dans l'app, abonnement actif dès que le webhook /api/billing/webhook est appliqué (ici
//      livré par `stripe listen`, comme en CI) → onboarding réel (7 étapes passées) → Inbox ;
//   5. résiliation : portail client Stripe ouvert depuis l'app (best effort sur l'IHM hébergée),
//      puis annulation IMMÉDIATE par l'API Stripe (preuve de fermeture sans attendre un mois) →
//      /inbox renvoie de nouveau vers /abonnement ;
//   6. nettoyage : utilisateur Supabase supprimé (admin API), abonnement Stripe restant annulé.
//
// Sans STRIPE_SECRET_KEY (clé de test Stripe) : étapes 1-3 + nettoyage seulement, message clair,
// exit 0. Avec une clé LIVE (vérifiée par GET /v1/balance, jamais en lisant la clé) : refus, exit 2.
//
//   cd app && set -a && source ~/.config/kairo/staging-app.env && set +a && npx next build \
//     && PLAYWRIGHT=/tmp/kairo-pw/node_modules/playwright/index.mjs node e2e/billing/journey.e2e.mjs [--shots <dossier>]
//
// `--dry-run` : affiche les étapes prévues (selon l'environnement déjà en place) sans toucher au
// réseau, à Stripe, à Supabase ni lancer l'app — pour relire le script sans dépenser de quota.
//
// RÈGLES DURES : jamais la prod (ref ealoldcwufvzytyhonpi, app.kairocareer.app) — vérifié avant
// tout appel admin ; jamais d'e-mail envoyé (generateLink seul, pas signInWithOtp) ; jamais de
// secret affiché ; Playwright headless seulement (chromium.launch() par défaut).
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { mkdirSync, openSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const APP_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

const args = process.argv.slice(2);
const DRY_RUN = args.includes("--dry-run");
const shotsAt = args.indexOf("--shots");
const SHOTS = shotsAt >= 0 ? args[shotsAt + 1] : null;
if (SHOTS && !DRY_RUN) mkdirSync(SHOTS, { recursive: true });

const STAGING_REF = process.env.KAIRO_STAGING_REF ?? "zuhndkoyaukaycmezzir";
const PROD_REF = "ealoldcwufvzytyhonpi";

/** Jamais la prod, quoi qu'il arrive : vérifié avant le premier appel admin. Arrête tout de suite. */
function assertStagingOnly(supabaseUrl) {
  if (!supabaseUrl || !supabaseUrl.includes(STAGING_REF) || supabaseUrl.includes(PROD_REF)) {
    console.error(
      `Adresse Supabase refusée (${supabaseUrl ? "pas la référence de staging" : "absente"}) : ce script ne parle qu'à ${STAGING_REF}.`,
    );
    process.exit(1);
  }
}

function randomEmail() {
  return `e2e-${Date.now()}-${randomBytes(4).toString("hex")}@example.com`;
}

/* ------------------------------------------------------------------ */
/* --dry-run : affiche le plan, ne touche à rien.                      */
/* ------------------------------------------------------------------ */
if (DRY_RUN) {
  const hasSupabase = Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
  const hasStripe = Boolean(process.env.STRIPE_SECRET_KEY);
  console.log("Plan (dry-run, aucun réseau, aucune action) :");
  console.log(`  env Supabase présente       : ${hasSupabase ? "oui" : "non"}`);
  console.log(`  STRIPE_SECRET_KEY présente   : ${hasStripe ? "oui (vérifierait le mode test/live via /v1/balance)" : "non"}`);
  console.log("  1. inscription — lien magique admin (generateLink), /auth/confirm, bouton « Se connecter »");
  console.log("  2. onboarding — /bienvenue sans abonnement : renvoi vers /abonnement (paywall avant l'accueil)");
  console.log("  3. paywall — /inbox protégé, tarifs 9 €/mois et 79 €/an sur /abonnement");
  if (hasStripe) {
    console.log("  4. paiement Stripe test — Checkout 4242 4242 4242 4242, webhook via `stripe listen`, onboarding réel, Inbox");
    console.log("  5. résiliation — portail (best effort) + annulation immédiate par l'API Stripe, re-vérif du verrou");
  } else {
    console.log("  4-5. SAUTÉES (pas de clé de test Stripe)");
  }
  console.log("  6. nettoyage — suppression de l'utilisateur Supabase, abonnement Stripe restant annulé");
  process.exit(0);
}

// Validée AVANT d'importer quoi que ce soit (playwright n'est pas dans app/node_modules — voir
// PLAYWRIGHT= dans l'en-tête) : un environnement incomplet doit échouer avec un message clair,
// jamais une trace de résolution de module.
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !SERVICE_ROLE_KEY) {
  console.error("Variables Supabase manquantes (NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY).");
  console.error("Charger ~/.config/kairo/staging-app.env : set -a; source ~/.config/kairo/staging-app.env; set +a");
  process.exit(1);
}
assertStagingOnly(SUPABASE_URL);

const { chromium } = await import(process.env.PLAYWRIGHT ?? "playwright");
const { createClient } = await import("@supabase/supabase-js");

const BASE_URL = process.env.E2E_BASE_URL;
const APP_PORT = Number(process.env.KAIRO_E2E_APP_PORT ?? (BASE_URL ? new URL(BASE_URL).port || 3000 : 3000));
const APP = BASE_URL ?? `http://127.0.0.1:${APP_PORT}`;
const spawnApp = !BASE_URL;

const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { autoRefreshToken: false, persistSession: false } });

let failures = 0;
async function step(name, fn) {
  try {
    await fn();
    console.log(`✔ ${name}`);
  } catch (err) {
    failures += 1;
    console.log(`✘ ${name}\n  ${String(err?.stack ?? err).split("\n").slice(0, 6).join("\n  ")}`);
  }
}

function shot(page, name) {
  if (!SHOTS) return Promise.resolve();
  return page.screenshot({ path: join(SHOTS, `${name}.png`) }).catch(() => {});
}

/* ------------------------------------------------------------------ */
/* Stripe — appels REST directs (pas de SDK) : jamais de secret affiché */
/* ------------------------------------------------------------------ */
const STRIPE_KEY = process.env.STRIPE_SECRET_KEY ?? null;

async function stripeFetch(path, { method = "GET", body } = {}) {
  const res = await fetch(`https://api.stripe.com/v1/${path}`, {
    method,
    headers: {
      authorization: `Bearer ${STRIPE_KEY}`,
      ...(body ? { "content-type": "application/x-www-form-urlencoded" } : {}),
    },
    body,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Stripe ${method} /${path} → ${res.status} : ${json.error?.message ?? "erreur inconnue"}`);
  return json;
}

/** Vrai si la clé est en mode LIVE — jamais déduit du préfixe de la clé, toujours de l'API. */
async function stripeIsLive() {
  const balance = await stripeFetch("balance");
  return balance.livemode === true;
}

async function stripeCancelSubscription(subscriptionId) {
  if (!subscriptionId) return;
  await stripeFetch(`subscriptions/${subscriptionId}`, { method: "DELETE" }).catch((err) => {
    // Déjà annulé / introuvable : pas un échec du nettoyage.
    if (!/No such subscription|already canceled/i.test(String(err.message))) throw err;
  });
}

/* ------------------------------------------------------------------ */
/* `stripe listen` — webhook local, comme en CI (docs/BILLING.md).     */
/* ------------------------------------------------------------------ */
async function startStripeListen(port) {
  return new Promise((resolve) => {
    const proc = spawn("stripe", ["listen", "--forward-to", `http://127.0.0.1:${port}/api/billing/webhook`, "--skip-update-check"], {
      env: { ...process.env, STRIPE_API_KEY: STRIPE_KEY },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let secret = null;
    const onData = (buf) => {
      const text = buf.toString("utf8");
      const m = text.match(/whsec_[A-Za-z0-9]+/);
      if (m && !secret) {
        secret = m[0];
        resolve({ proc, secret });
      }
    };
    proc.stdout.on("data", onData);
    proc.stderr.on("data", onData);
    proc.on("error", () => resolve({ proc: null, secret: null }));
    setTimeout(() => resolve({ proc, secret }), 15_000); // pas de secret après 15 s : on continue sans
  });
}

function hasStripeCli() {
  return new Promise((resolve) => {
    const p = spawn("stripe", ["--version"], { stdio: "ignore" });
    p.on("error", () => resolve(false));
    p.on("exit", (code) => resolve(code === 0));
  });
}

/* ------------------------------------------------------------------ */
/* App — `next start` (le build est supposé déjà fait, comme scanner.e2e.mjs). */
/* ------------------------------------------------------------------ */
function spawnNextStart(port, extraEnv) {
  const log = join(tmpdir(), `kairo-e2e-billing-${process.pid}.log`);
  const out = openSync(log, "a");
  const env = { ...process.env, ...extraEnv, NEXT_TELEMETRY_DISABLED: "1" };
  const proc = spawn(join(APP_DIR, "node_modules", ".bin", "next"), ["start", "-p", String(port)], {
    cwd: APP_DIR,
    env,
    stdio: ["ignore", out, out],
    detached: true,
  });
  return { proc, log };
}

async function waitForApp(log) {
  const until = Date.now() + 120_000;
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

/** Recharge `path` jusqu'à ce qu'il n'y ait plus de redirection vers `/abonnement` (ou l'inverse). */
async function pollUntil(page, path, { until, timeoutMs = 60_000, intervalMs = 2000 } = {}) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    await page.goto(`${APP}${path}`, { waitUntil: "domcontentloaded" });
    if (until(page.url())) return;
    if (Date.now() > deadline) throw new Error(`toujours « ${page.url()} » après ${timeoutMs}ms (attendu : ${path} libre de redirection)`);
    await new Promise((r) => setTimeout(r, intervalMs));
  }
}

/* ------------------------------------------------------------------ */
/* Onboarding réel (7 étapes, toutes « Plus tard ») — components/onboarding/*. */
/* ------------------------------------------------------------------ */
async function skipOnboarding(page) {
  await page.waitForURL(/\/bienvenue/, { timeout: 30_000 });
  for (let i = 0; i < 7; i += 1) {
    await page.getByRole("button", { name: "Plus tard" }).click();
    await page.waitForLoadState("networkidle");
  }
  await page.getByRole("button", { name: /Ouvrir Kairo|Voir toutes mes offres/ }).click();
  await page.waitForURL(/^(?!.*\/bienvenue)/, { timeout: 30_000 });
}

/* ------------------------------------------------------------------ */
/* Programme                                                           */
/* ------------------------------------------------------------------ */
let userId = null;
let email = null;
let stripeSubscriptionId = null;
let app = null;
let listen = null;
let browser = null;

try {
  // --- Stripe : présence et mode, AVANT toute dépense réseau de plus. ---
  const stripeReady = { usable: false, reason: null };
  if (!STRIPE_KEY) {
    stripeReady.reason = "pas de clé de test Stripe";
  } else {
    const live = await stripeIsLive();
    if (live) {
      console.error("Clé Stripe LIVE détectée (GET /v1/balance → livemode: true) — refus, jamais la prod/live.");
      process.exit(2);
    }
    stripeReady.usable = true;
  }

  let webhookSecret = null;
  if (stripeReady.usable) {
    if (await hasStripeCli()) {
      listen = await startStripeListen(APP_PORT);
      if (listen.secret) webhookSecret = listen.secret;
      else {
        console.log("ⓘ `stripe listen` n'a pas donné de secret de webhook en 15 s — étapes 4-5 sautées.");
        stripeReady.usable = false;
        stripeReady.reason = "webhook local indisponible (`stripe listen` muet)";
      }
    } else {
      console.log("ⓘ CLI `stripe` introuvable — étapes 4-5 sautées (webhook local impossible).");
      stripeReady.usable = false;
      stripeReady.reason = "CLI stripe absente";
    }
  }

  // --- App : next start, avec le secret de webhook s'il a été capturé. ---
  let log = null;
  if (spawnApp) {
    const spawned = spawnNextStart(APP_PORT, webhookSecret ? { STRIPE_WEBHOOK_SECRET: webhookSecret } : {});
    app = spawned.proc;
    log = spawned.log;
    await waitForApp(log);
  } else {
    await waitForApp("(E2E_BASE_URL fourni, pas de journal local)");
  }

  browser = await chromium.launch({ headless: true });
  const ctx = await browser.newContext({ locale: "fr-FR" });
  const page = await ctx.newPage();

  await step("1. inscription — lien magique admin (generateLink, aucun e-mail), bouton de confirmation", async () => {
    email = randomEmail();
    const { data, error } = await admin.auth.admin.generateLink({ type: "magiclink", email });
    assert.ifError(error);
    const tokenHash = data?.properties?.hashed_token;
    assert.ok(tokenHash, "generateLink n'a pas renvoyé de hashed_token");
    userId = data?.user?.id ?? null;
    assert.ok(userId, "generateLink n'a pas renvoyé d'utilisateur");
    await page.goto(`${APP}/auth/confirm?token_hash=${tokenHash}&type=magiclink`);
    await page.getByRole("button", { name: "Se connecter" }).click();
    // Sans abonnement, le milieu (middleware) renvoie tout de suite vers le paiement : la
    // connexion elle-même prouve déjà le paywall (étape 3).
    await page.waitForURL(/\/abonnement/, { timeout: 30_000 });
    assert.ok((await ctx.cookies()).some((c) => c.name.startsWith("sb-") && c.name.includes("auth-token")), "pas de cookie de session");
    await shot(page, "01-connecte-abonnement");
  });

  await step("2. onboarding — /bienvenue exige l'abonnement (paywall avant l'accueil, sans lui)", async () => {
    await page.goto(`${APP}/bienvenue`);
    await page.waitForURL(/\/abonnement/, { timeout: 15_000 });
  });

  await step("3. paywall — /inbox protégé, tarifs 9 €/mois et 79 €/an affichés", async () => {
    await page.goto(`${APP}/inbox`);
    await page.waitForURL(/\/abonnement/, { timeout: 15_000 });
    await page.getByText("9 €").first().waitFor();
    await page.getByText("79 €").first().waitFor();
    await shot(page, "03-paywall-tarifs");
  });

  if (!stripeReady.usable) {
    console.log(`\nStripe : étapes 4-5 sautées (${stripeReady.reason ?? "pas de clé de test"}).`);
  } else {
    await step("4. paiement Stripe test — Checkout 4242 4242 4242 4242, webhook, onboarding, Inbox", async () => {
      await page.goto(`${APP}/abonnement`);
      await page.getByRole("button", { name: /^S'abonner/ }).click();
      await page.waitForURL(/checkout\.stripe\.com/, { timeout: 30_000 });
      await fillStripeTestCheckout(page);
      await page.getByRole("button", { name: /^(S'abonner|Payer|Subscribe|Pay)/ }).click();
      await page.waitForURL(new RegExp(`${escapeRe(APP)}/abonnement\\?billing=success`), { timeout: 60_000 });
      // Le webhook (stripe listen) met quelques secondes ; la page attend elle-même puis ouvre
      // /bienvenue (abonnement actif) — docs/BILLING.md § Paywall.
      await page.waitForURL(/\/bienvenue/, { timeout: 60_000 });
      await shot(page, "04-abonnement-actif-bienvenue");
      await skipOnboarding(page);
      await page.goto(`${APP}/inbox`);
      assert.match(page.url(), /\/inbox$/, "toujours redirigé après le paiement : abonnement non reconnu");
      await shot(page, "04-inbox-pro");

      const { data: sub } = await admin.from("subscription").select("stripe_subscription_id").eq("user_id", userId).maybeSingle();
      stripeSubscriptionId = sub?.stripe_subscription_id ?? null;
      assert.ok(stripeSubscriptionId, "aucun abonnement Stripe enregistré pour ce compte après le paiement");
    });

    await step("5. résiliation — portail (best effort) puis annulation immédiate par l'API, verrou revérifié", async () => {
      await cancelViaPortal(page).catch((err) => {
        console.log(`  ⚠ portail Stripe : ${err.message} (non bloquant, l'annulation API fait foi)`);
      });
      await stripeCancelSubscription(stripeSubscriptionId);
      await pollUntil(page, "/inbox", { until: (url) => /\/abonnement$/.test(url), timeoutMs: 60_000 });
      await shot(page, "05-verrou-referme");
    });
  }
} finally {
  await step("6. nettoyage — utilisateur Supabase supprimé, abonnement Stripe restant annulé", async () => {
    if (STRIPE_KEY && stripeSubscriptionId) await stripeCancelSubscription(stripeSubscriptionId).catch(() => {});
    if (userId) {
      const { error } = await admin.auth.admin.deleteUser(userId);
      if (error && !/not.?found/i.test(error.message)) throw error;
    }
  });
  if (browser) await browser.close().catch(() => {});
  if (app) {
    try {
      process.kill(-app.pid, "SIGTERM");
    } catch {
      /* déjà arrêté */
    }
  }
  if (listen?.proc) {
    try {
      listen.proc.kill("SIGTERM");
    } catch {
      /* déjà arrêté */
    }
  }
}

console.log(failures ? `\n${failures} échec(s).` : "\nTout passe.");
process.exit(failures ? 1 : 0);

/* ------------------------------------------------------------------ */
/* Aides Stripe Checkout / Portail — IHM hébergée, sélecteurs stables   */
/* (ids documentés par Stripe pour l'automatisation de Checkout).      */
/* ------------------------------------------------------------------ */
function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

async function fillStripeTestCheckout(page) {
  await page.locator("#cardNumber, input[name='cardnumber'], input[autocomplete='cc-number']").first().fill("4242424242424242");
  await page.locator("#cardExpiry, input[name='exp-date'], input[autocomplete='cc-exp']").first().fill("12/34");
  await page.locator("#cardCvc, input[name='cvc'], input[autocomplete='cc-csc']").first().fill("123");
  const name = page.locator("#billingName, input[name='billingName'], input[autocomplete='cc-name']").first();
  if (await name.count()) await name.fill("E2E Test");
  const zip = page.locator("#billingPostalCode, input[name='postalCode'], input[autocomplete='postal-code']").first();
  if (await zip.count()) await zip.fill("1000");
  // Case CGV + CGU obligatoire (consent_collection.terms_of_service, lib/legal.ts).
  const consent = page.getByRole("checkbox").first();
  if (await consent.count()) await consent.check({ force: true }).catch(() => {});
}

/** Best effort : ouvre le portail depuis l'app et planifie une résiliation en fin de période. */
async function cancelViaPortal(page) {
  await page.goto(`${APP}/reglages#abonnement`);
  await page.getByRole("button", { name: /^Gérer l'abonnement/ }).click();
  await page.waitForURL(/billing\.stripe\.com|checkout\.stripe\.com/, { timeout: 30_000 });
  await page.getByRole("button", { name: /Cancel plan|Annuler l.?abonnement|Résilier/i }).first().click();
  await page.getByRole("button", { name: /Cancel plan|Confirm|Confirmer|Annuler l.?abonnement/i }).first().click();
  await page.waitForURL(/\/reglages/, { timeout: 30_000 });
}
