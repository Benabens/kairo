// Parcours landing → « Connexion » → premier écran de l'app, chronométré, avec HAR.
// node journey.mjs <label> [--w 1440|390] [--net fast3g] [--ben] [--link connexion|signup] [--cold <s>]
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
import { sessionCookies, revoke } from "./session.mjs";

const args = process.argv.slice(2);
const label = args[0] ?? "run";
const opt = (k, d) => {
  const i = args.indexOf(`--${k}`);
  return i < 0 ? d : args[i + 1] ?? true;
};
const W = Number(opt("w", 1440));
const NET = opt("net", "none");
const BEN = args.includes("--ben");
const LINK = opt("link", "connexion");
const COLD = Number(opt("cold", 0));
const OUT = `out/${label}`;
mkdirSync(OUT, { recursive: true });

if (COLD) {
  console.log(`pause ${COLD} s (aucune requête)…`);
  await new Promise((r) => setTimeout(r, COLD * 1000));
}

const NOGPU = args.includes("--nogpu");
const browser = await chromium.launch(NOGPU ? { headless: true } : { headless: true, channel: "chrome", args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] });
const context = await browser.newContext({
  viewport: W <= 500 ? { width: W, height: 844 } : { width: W, height: 900 },
  deviceScaleFactor: W <= 500 ? 3 : 1,
  isMobile: W <= 500,
  hasTouch: W <= 500,
  locale: "fr-FR",
  timezoneId: "Europe/Zurich",
  recordHar: { path: `${OUT}/trace.har`, content: "omit" },
});
let session = null;
if (BEN) {
  session = await sessionCookies();
  await context.addCookies(session.cookies);
}
const page = await context.newPage();
const cdp = await context.newCDPSession(page);
if (NET === "fast3g") {
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", {
    offline: false,
    latency: 562.5,
    downloadThroughput: (1.6 * 1024 * 1024) / 8 * 0.9,
    uploadThroughput: (750 * 1024) / 8 * 0.9,
  });
}

const t0 = Date.now();
const log = [];
const mark = (what) => {
  const ms = Date.now() - t0;
  log.push({ ms, what });
  console.log(String(ms).padStart(6), "ms", what);
};
const problems = [];
page.on("console", (m) => {
  if (m.type() === "error" || m.type() === "warning") problems.push({ ms: Date.now() - t0, kind: `console.${m.type()}`, text: m.text().slice(0, 300), url: page.url() });
});
page.on("pageerror", (e) => problems.push({ ms: Date.now() - t0, kind: "pageerror", text: String(e).slice(0, 300), url: page.url() }));
page.on("response", (r) => {
  if (r.status() >= 400) problems.push({ ms: Date.now() - t0, kind: `http ${r.status()}`, text: `${r.request().method()} ${r.url().slice(0, 160)}` });
});
page.on("requestfailed", (r) => {
  const f = r.failure()?.errorText ?? "";
  problems.push({ ms: Date.now() - t0, kind: "failed", text: `${r.request?.method?.() ?? r.method()} ${r.url().slice(0, 160)} ${f}` });
});
page.on("framenavigated", (f) => {
  if (f === page.mainFrame()) mark(`navigated ${f.url()}`);
});

mark("goto landing");
await page.goto("https://kairocareer.app/", { waitUntil: "load", timeout: 120_000 });
mark("landing load");
const landingNav = await page.evaluate(() => JSON.parse(JSON.stringify(performance.getEntriesByType("navigation")[0])));

const sel = LINK === "signup" ? "a[data-signup]" : 'a:text-is("Connexion")';
const link = page.locator(sel).first();
await link.scrollIntoViewIfNeeded().catch(() => {});
mark(`click ${LINK}`);
const tClick = Date.now();
await Promise.all([
  page.waitForURL(/app\.kairocareer\.app/, { timeout: 120_000 }),
  link.click({ timeout: 20_000 }).catch(async () => {
    // menu replié à 390 : on suit le lien directement
    const href = await link.getAttribute("href");
    mark(`lien caché, goto ${href}`);
    await page.goto(href);
  }),
]);
mark("url app");
await page.waitForLoadState("domcontentloaded", { timeout: 120_000 });
mark("domcontentloaded");
await page.waitForLoadState("load", { timeout: 120_000 });
mark("load");
// Premier écran « utilisable » : un h1 visible ou le formulaire de connexion.
// Contenu RÉEL : la sidebar lue dans la base (le cadre en squelette n'a aucun lien) ou le formulaire de connexion.
await page
  .locator('nav a[href="/inbox"], aside a[href="/inbox"], form input[type=email], .paywall-cta, h1:text-is("Dis à Kairo ce que tu cherches")')
  .first()
  .waitFor({ state: "visible", timeout: 120_000 })
  .catch(() => mark("pas de contenu réel visible"));
mark("contenu visible");
const tReal = Date.now();
// Hydratation : React a posé ses clés sur le corps.
await page
  .waitForFunction(() => {
    const el = document.querySelector("main, body > div");
    return !!el && Object.keys(el).some((k) => k.startsWith("__react"));
  }, null, { timeout: 120_000 })
  .catch(() => mark("hydratation non vue"));
mark("hydraté");
await page.waitForLoadState("networkidle", { timeout: 60_000 }).catch(() => mark("networkidle non atteint"));
mark("networkidle");
const total = Date.now() - tClick;

const appNav = await page.evaluate(() => {
  const n = performance.getEntriesByType("navigation")[0];
  const paint = Object.fromEntries(performance.getEntriesByType("paint").map((p) => [p.name, Math.round(p.startTime)]));
  return {
    timeOrigin: performance.timeOrigin,
    url: location.href,
    redirectCount: n.redirectCount,
    redirect: Math.round(n.redirectEnd - n.redirectStart),
    ttfb: Math.round(n.responseStart),
    responseEnd: Math.round(n.responseEnd),
    dcl: Math.round(n.domContentLoadedEventEnd),
    load: Math.round(n.loadEventEnd),
    transfer: n.transferSize,
    decoded: n.decodedBodySize,
    paint,
    resources: performance.getEntriesByType("resource").map((r) => ({
      name: r.name.replace(location.origin, "").slice(0, 120),
      start: Math.round(r.startTime),
      dur: Math.round(r.duration),
      size: r.transferSize,
      type: r.initiatorType,
    })),
  };
});
await page.screenshot({ path: `${OUT}/arrivee.png` });
writeFileSync(`${OUT}/result.json`, JSON.stringify({ label, W, NET, BEN, LINK, total, log, problems, landingNav, appNav }, null, 2));
const fcpAbs = appNav.timeOrigin + (appNav.paint["first-contentful-paint"] ?? NaN);
const summary = { clicToFirstPaint: Math.round(fcpAbs - tClick), clicToReal: tReal - tClick, clicToIdle: total, navStartAfterClick: Math.round(appNav.timeOrigin - tClick) };
writeFileSync(`${OUT}/summary.json`, JSON.stringify(summary));
console.log(`RÉSUMÉ clic→1er affichage ${summary.clicToFirstPaint} ms · clic→contenu réel ${summary.clicToReal} ms · clic→réseau calme ${total} ms · navigation partie ${summary.navStartAfterClick} ms après le clic`);
console.log(`\nTOTAL clic → réseau calme : ${total} ms ; arrivée ${appNav.url}`);
console.log(`document app : ttfb ${appNav.ttfb} · responseEnd ${appNav.responseEnd} · dcl ${appNav.dcl} · load ${appNav.load} · ${Math.round(appNav.decoded / 1024)} Ko décodés · FCP ${appNav.paint["first-contentful-paint"]}`);
const slow = appNav.resources.filter((r) => r.dur > 500).sort((a, b) => b.dur - a.dur).slice(0, 12);
for (const r of slow) console.log(`  lent ${r.dur} ms (début ${r.start}) ${r.type} ${r.name}`);
for (const p of problems) console.log(`  ! ${p.ms} ${p.kind} ${p.text}`);
await context.close();
await browser.close();
if (session) console.log("session fermée :", await revoke(session.accessToken));
