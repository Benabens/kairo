// Landing → app, SANS compte (chantier fluidité, 24/11/2026) : pour chaque passage, la landing puis le clic
// « Connexion » jusqu'à /login, mesurés dans le navigateur (Navigation Timing, LCP, ressources).
//
//   node fluidite-entry.mjs [landing] [passes]        (défaut : https://kairocareer.app, 5)
//   CHROME=<chemin de chrome-headless-shell> si le Chromium de Playwright n'est pas celui installé.
//
// Tour 2 (25/11) : l'effet d'un preconnect vers l'app, sans toucher au dépôt de la landing.
//   KAIRO_ENTRY_HINT=none|static|hover   none (défaut) : la landing telle qu'en ligne ; static : la balise
//     <link rel="preconnect"> ajoutée en tête du document servi (en-têtes, CSP comprise, inchangés) ; hover : la même
//     balise posée par un script quand le pointeur vise un lien d'inscription (pointerover / focus).
//   KAIRO_ENTRY_WAIT=<ms>   temps passé sur la landing avant de viser le bouton (défaut 400).
//   Avant chaque clic, le pointeur reste 250 ms sur le lien, quel que soit le cas.
import { chromium } from "playwright";

const LANDING = process.argv[2] ?? "https://kairocareer.app";
const RUNS = Number(process.argv[3] ?? 5);
const HINT = process.env.KAIRO_ENTRY_HINT ?? "none";
const WAIT = Number(process.env.KAIRO_ENTRY_WAIT ?? 400);
const APP = "https://app.kairocareer.app";
const PRECONNECT = `<link rel="preconnect" href="${APP}">`;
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
  if (HINT === "static") {
    await page.route((u) => u.origin === new URL(LANDING).origin && u.pathname === new URL(LANDING).pathname, async (route) => {
      const res = await route.fetch();
      const body = (await res.text()).replace("<head>", `<head>${PRECONNECT}`);
      await route.fulfill({ response: res, body });
    });
  }
  if (HINT === "hover") {
    await page.addInitScript((app) => {
      const warm = (e) => {
        if (!(e.target instanceof Element) || !e.target.closest(`a[href^="${app}/"]`)) return;
        removeEventListener("pointerover", warm, true); removeEventListener("focusin", warm, true);
        const l = document.createElement("link"); l.rel = "preconnect"; l.href = app; document.head.append(l);
      };
      addEventListener("pointerover", warm, true); addEventListener("focusin", warm, true);
    }, APP);
  }
  await page.goto(LANDING, { waitUntil: "load" });
  await page.waitForTimeout(WAIT);
  const landing = await page.evaluate(navTiming);
  const link = page.locator('a[href*="app.kairocareer.app/login"]').first();
  await link.hover();
  await page.waitForTimeout(250);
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
