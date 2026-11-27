// Lighthouse (performance) sur chaque écran de l'app, connecté, contre le banc (chantier chargement, 27/11/2026).
//
//   node scripts/perf/chargement-lighthouse.mjs <base> <dossier de sortie> [passes] [mobile|desktop|both] [routes…]
//
// Build de production du banc (`fluidite-bench.sh up`), jamais `next dev`. Un seul Chrome à la fois. Connexion par le
// lien du faux Auth (comme fluidite-clicks.mjs), puis Lighthouse dans le MÊME onglet (cookies de session), CSP
// contournée : celle de l'app n'autorise que *.supabase.co, pas le faux Supabase local. Mobile = réglage par défaut
// de Lighthouse (Moto G Power, 4G lente simulée : 150 ms de RTT, 1,6 Mbit/s, processeur ×4) ; desktop = son préréglage.
// Une passe = un chargement à froid (cache du navigateur vidé par Lighthouse). Sortie : un JSON par passe + résumé.
// Dépendances (une fois, node_modules ignoré) : cd scripts/perf && npm i --no-save lighthouse@12 puppeteer-core
import fs from "node:fs";
import path from "node:path";
import lighthouse from "lighthouse";
import desktopConfig from "lighthouse/core/config/desktop-config.js";
import * as chromeLauncher from "chrome-launcher";
import puppeteer from "puppeteer-core";

const [BASE = "http://localhost:3151", OUT = "lh-out", RUNS = "2", FORM = "both", ...ROUTES_ARG] = process.argv.slice(2);
const SIM = process.env.KAIRO_SIM_URL ?? "http://127.0.0.1:54512";
const OWNER = process.env.KAIRO_OWNER_EMAIL ?? "abensur.benjamin@gmail.com";
const ROUTES = ROUTES_ARG.length ? ROUTES_ARG : [
  "/", "/inbox", "/pipeline", "/entreprises", "/reseau", "/courrier", "/echeances", "/entrainement",
  "/entretiens", "/leviers", "/cv", "/reglages", "/capture",
];
const CHROME = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
fs.mkdirSync(OUT, { recursive: true });

const chrome = await chromeLauncher.launch({ chromePath: CHROME, chromeFlags: ["--headless=new", "--no-first-run"] });
const browser = await puppeteer.connect({ browserURL: `http://127.0.0.1:${chrome.port}` });
const page = await browser.newPage();
await page.setBypassCSP(true);

// ── Connexion par le lien du faux Auth ─────────────────────────────────────────────────────────────
await page.goto(`${BASE}/login`, { waitUntil: "domcontentloaded" });
await page.type('input[type="email"]', OWNER);
await page.evaluate(() => [...document.querySelectorAll("button")].find((b) => /^Recevoir (un|le) lien/.test(b.textContent.trim()))?.click());
await page.waitForSelector(".login-msg", { timeout: 20000 });
const mails = (await (await fetch(`${SIM}/__mailbox`)).json()).filter((m) => m.to === OWNER);
await page.goto(mails.at(-1).link, { waitUntil: "domcontentloaded" });
await page.evaluate(() => [...document.querySelectorAll("button")].find((b) => /Continuer|Se connecter|Entrer|Confirmer/.test(b.textContent))?.click());
await page.waitForFunction(() => !location.pathname.startsWith("/auth") && !location.pathname.startsWith("/login"), { timeout: 30000 });
await page.goto(`${BASE}/inbox`, { waitUntil: "load" });
// Une première visite de chaque écran : le serveur a compilé ses modules, la mesure ne paie pas un démarrage à froid.
for (const r of ROUTES) await page.goto(`${BASE}${r}`, { waitUntil: "load" });

// Cookies gardés (disableStorageReset), mais cache HTTP vidé avant chaque passe : un vrai premier chargement.
const cdp = await page.createCDPSession();
const forms = FORM === "both" ? ["mobile", "desktop"] : [FORM];
const rows = [];
for (const form of forms) {
  for (const route of ROUTES) {
    for (let i = 1; i <= Number(RUNS); i++) {
      await cdp.send("Network.clearBrowserCache");
      const flags = { output: "json", onlyCategories: ["performance"], logLevel: "error", disableStorageReset: true };
      const res = await lighthouse(`${BASE}${route}`, flags, form === "desktop" ? desktopConfig : undefined, page);
      const lhr = res?.lhr;
      if (!lhr || lhr.runtimeError) { console.error(form, route, i, lhr?.runtimeError?.code ?? "échec"); continue; }
      const slug = route.replace(/[^a-z0-9]+/gi, "_") || "_";
      fs.writeFileSync(path.join(OUT, `${form}-${slug}-${i}.json`), JSON.stringify(lhr));
      const a = lhr.audits;
      const items = a["resource-summary"]?.details?.items ?? [];
      const kb = (t) => Math.round((items.find((x) => x.resourceType === t)?.transferSize ?? 0) / 1024);
      const row = {
        form, route, i, url: lhr.finalDisplayedUrl,
        score: Math.round(lhr.categories.performance.score * 100),
        FCP: Math.round(a["first-contentful-paint"].numericValue), LCP: Math.round(a["largest-contentful-paint"].numericValue),
        TBT: Math.round(a["total-blocking-time"].numericValue), CLS: +a["cumulative-layout-shift"].numericValue.toFixed(3),
        SI: Math.round(a["speed-index"].numericValue), TTFB: Math.round(a["server-response-time"]?.numericValue ?? 0),
        docKB: Math.round((a["network-requests"]?.details?.items?.[0]?.transferSize ?? 0) / 1024),
        jsKB: kb("script"), cssKB: kb("stylesheet"), fontKB: kb("font"), totKB: kb("total"),
      };
      rows.push(row);
      console.log(JSON.stringify(row));
    }
  }
}
fs.writeFileSync(path.join(OUT, "summary.json"), JSON.stringify(rows, null, 1));
await browser.disconnect();
await chrome.kill();
