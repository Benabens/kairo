/**
 * Stripe pour Kairo : produit, prix, portail, webhook — puis clés dans Vercel.
 * Lancé par scripts/setup-stripe-live.sh, qui demande les clés en saisie masquée
 * et les passe par l'environnement de CE processus seulement. Rien n'est écrit
 * sur disque, aucun secret n'est affiché. La logique vit dans
 * app/src/lib/stripe-setup.ts (testée sans réseau).
 */
import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import Stripe from "stripe";
import { sellingBlockers } from "../src/lib/legal";
import { setupStripe } from "../src/lib/stripe-setup";

const APP_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const flag = (name: string) => args.includes(name);
const value = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};

const test = flag("--test");
const dryRun = flag("--dry-run");
const noVercel = flag("--no-vercel") || test || dryRun;
const mode = test ? "test" : "live";
const site = (value("--site") ?? "").replace(/\/+$/, "");

function die(message: string): never {
  console.error(`✗ ${message}`);
  process.exit(1);
}

const setupKey = process.env.STRIPE_SETUP_KEY ?? "";
const runtimeKey = process.env.STRIPE_RUNTIME_KEY ?? "";
const keyRe = new RegExp(`^(sk|rk)_${mode}_`);
if (!site) die("--site manquant (ex. --site https://kairocareer.app).");
if (!keyRe.test(setupKey)) die(`Clé de mise en place refusée : attendu une clé ${mode} (sk_${mode}_… ou rk_${mode}_…).`);
if (runtimeKey && !keyRe.test(runtimeKey)) die(`Clé de l'app refusée : attendu une clé ${mode} (rk_${mode}_… de préférence).`);
if (!test && /localhost|127\.0\.0\.1|vercel\.app/.test(site) && !flag("--allow-any-site")) {
  die(`En live, le webhook doit viser le domaine définitif, pas « ${site} » (forcer : --allow-any-site).`);
}

// On ne branche pas la vente tant qu'une mention obligatoire manque : l'app refuserait de
// toute façon d'ouvrir un paiement (lib/billing.ts), autant le dire avant de toucher à Stripe.
const missingLegal = sellingBlockers();
if (!test && missingLegal.length) {
  const what = `Vente pas en règle — à remplir dans app/src/lib/legal.ts : ${missingLegal.join(" ; ")}.`;
  if (dryRun) console.warn(`⚠ ${what}`);
  else die(`${what} Un essai à blanc reste possible : --dry-run.`);
}

// Les clés ne restent que dans ce processus : rien n'en hérite (la CLI Vercel reçoit la valeur sur stdin).
delete process.env.STRIPE_SETUP_KEY;
delete process.env.STRIPE_RUNTIME_KEY;

const stripe = new Stripe(setupKey);
const apiVersion = String(stripe.getApiField("version"));
console.log(`▶ Stripe ${mode.toUpperCase()}${dryRun ? " — essai à blanc, aucune écriture" : ""} · site ${site} · API ${apiVersion}`);

const report = await setupStripe(stripe, { site, dryRun, rotateWebhook: flag("--rotate-webhook"), apiVersion }).catch((err: unknown) => {
  const e = err as { type?: string; code?: string; message?: string };
  die(`Stripe a refusé : ${e.type ?? "erreur"}${e.code ? ` (${e.code})` : ""} — ${e.message ?? String(err)}`);
});
for (const step of report.steps) console.log(`   ${step.action === "attention" ? "⚠" : "✓"} ${step.what} — ${step.action} : ${step.detail}`);

function vercelPut(name: string, secret: string, sensitive: boolean): boolean {
  const res = spawnSync("vercel", ["env", "add", name, "production", "--force", ...(sensitive ? ["--sensitive"] : [])], {
    cwd: APP_DIR,
    input: secret,
    stdio: ["pipe", "ignore", "ignore"],
  });
  console.log(`   ${res.status === 0 ? "✓" : "✗"} ${name} → Vercel production${sensitive ? " (sensible)" : ""}`);
  return res.status === 0;
}

if (noVercel) {
  console.log(`▶ Vercel : rien n'est poussé (${dryRun ? "--dry-run" : test ? "--test" : "--no-vercel"}).`);
  if (report.webhookSecret) console.log("   Secret du webhook : à lire dans le dashboard Stripe (Developers → Webhooks → l'endpoint → Signing secret).");
} else {
  console.log("▶ Clés → Vercel (production)…");
  let ok = true;
  if (runtimeKey) ok = vercelPut("STRIPE_SECRET_KEY", runtimeKey, true) && ok;
  else console.log("   · STRIPE_SECRET_KEY : aucune clé d'app saisie — laissée telle quelle");
  if (report.webhookSecret) ok = vercelPut("STRIPE_WEBHOOK_SECRET", report.webhookSecret, true) && ok;
  else console.log("   · STRIPE_WEBHOOK_SECRET : webhook déjà en place — secret laissé tel quel (nouveau secret : --rotate-webhook)");
  // Marqueur lu par deploy.sh : la prod est en live, ne plus y pousser les clés de test de .env.local.
  if (runtimeKey || report.webhookSecret) ok = vercelPut("KAIRO_STRIPE_LIVE", "1", false) && ok;
  if (!ok) {
    die(
      report.webhookSecret
        ? "Une variable n'a pas pu être posée dans Vercel (vercel login ? projet lié ?). Le secret du webhook créé à l'instant est perdu : relancer avec --rotate-webhook."
        : "Une variable n'a pas pu être posée dans Vercel (vercel login ? projet lié ?). Relancer : le script est idempotent.",
    );
  }
  console.log("✅ Stripe live prêt. Redéployer (./deploy.sh depuis un worktree propre), puis ouvrir /api/billing/diag connecté en propriétaire.");
}
