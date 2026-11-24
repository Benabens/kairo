// Landing → app, SANS compte (chantier fluidité, 24/11/2026) : pour chaque passage, la landing puis le clic
// « Connexion » jusqu'à /login, mesurés dans le navigateur (Navigation Timing, LCP, ressources).
//
//   node fluidite-entry.mjs [landing] [passes]        (défaut : https://kairocareer.app, 5)
//   CHROME=<chemin de chrome-headless-shell> si le Chromium de Playwright n'est pas celui installé.
import { chromium } from "playwright";

const LANDING = process.argv[2] ?? "https://kairocareer.app";
const RUNS = Number(process.argv[3] ?? 5);
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});

const navTiming = () => {
  const n = performance.getEntriesByType("navigation")[0];
  const lcp = performance.getEntriesByType("largest-contentful-paint").at(-1);
  const res = performance.getEntriesByType("resource");
  const r = (x) => Math.round(x);
  return {
    url: location.pathname,
    redirect: r(n.redirectEnd - n.redirectStart),
    dns: r(n.domainLookupEnd - n.domainLookupStart),
    connect: r(n.connectEnd - n.connectStart),
    ttfb: r(n.responseStart - n.startTime),
    domInteractive: r(n.domInteractive - n.startTime),
    dcl: r(n.domContentLoadedEventEnd - n.startTime),
    load: r(n.loadEventEnd - n.startTime),
    lcp: lcp ? r(lcp.startTime) : null,
    resources: res.length,
    jsKb: r(res.filter((x) => x.initiatorType === "script").reduce((s, x) => s + x.transferSize, 0) / 1024),
    cssKb: r(res.filter((x) => x.name.endsWith(".css")).reduce((s, x) => s + x.transferSize, 0) / 1024),
  };
};

const rows = [];
for (let i = 0; i < RUNS; i++) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await page.addInitScript(() => {
    new PerformanceObserver(() => {}).observe({ type: "largest-contentful-paint", buffered: true });
  });
  await page.goto(LANDING, { waitUntil: "load" });
  await page.waitForTimeout(400);
  const landing = await page.evaluate(navTiming);
  const link = page.locator('a[href*="app.kairocareer.app/login"]').first();
  const t0 = Date.now();
  await Promise.all([page.waitForURL(/\/login/, { waitUntil: "commit" }), link.click()]);
  await page.locator("h1").first().waitFor();
  const clickToH1 = Date.now() - t0;
  await page.waitForTimeout(1500);
  const login = await page.evaluate(navTiming);
  rows.push({ pass: i + 1, landing_ttfb: landing.ttfb, landing_lcp: landing.lcp, click_to_login_h1: clickToH1, ...Object.fromEntries(Object.entries(login).map(([k, v]) => [`login_${k}`, v])) });
  await ctx.close();
}
await browser.close();
console.table(rows);
const med = (k) => {
  const a = rows.map((r) => r[k]).filter((x) => typeof x === "number").sort((x, y) => x - y);
  return a[Math.floor(a.length / 2)];
};
console.log(JSON.stringify(Object.fromEntries(Object.keys(rows[0]).filter((k) => k !== "pass" && k !== "login_url").map((k) => [k, med(k)]))));
