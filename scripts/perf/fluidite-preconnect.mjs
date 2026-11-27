// Banc fluidité, tour 2 — preconnect de la landing mesuré dans un VRAI profil (contexte persistant, pas le contexte « privé » de Playwright où Chrome coupe les
// indices réseau). Pour chaque passage : profil neuf, landing en prod, WAIT ms (1,5 s), visée 250 ms, clic → /login.
// « static » injecte <link rel="preconnect"> dans la landing servie (rien n'est modifié en prod).
// Usage : CHROME=<chrome-headless-shell> RUNS=4 WAIT=1500 node fluidite-preconnect.mjs
import { chromium } from "playwright";
import { mkdtempSync, rmSync } from "node:fs"; import { tmpdir } from "node:os"; import { join } from "node:path";
const APP = "https://app.kairocareer.app";
const WAIT = Number(process.env.WAIT ?? 1500);
const rows = [];
for (let i = 0; i < Number(process.env.RUNS ?? 4); i++) for (const hint of ["none", "static"]) {
  const dir = mkdtempSync(join(tmpdir(), "kp-"));
  const ctx = await chromium.launchPersistentContext(dir, { executablePath: process.env.CHROME, headless: true, viewport: { width: 1440, height: 900 }, ignoreDefaultArgs: ["--disable-background-networking"] });
  const page = ctx.pages()[0] ?? await ctx.newPage();
  if (hint === "static") await page.route((u) => u.href === "https://kairocareer.app/", async (route) => {
    const res = await route.fetch(); await route.fulfill({ response: res, body: (await res.text()).replace("<head>", `<head><link rel="preconnect" href="${APP}">`) });
  });
  await page.goto("https://kairocareer.app/", { waitUntil: "load" });
  await page.waitForTimeout(WAIT);
  const link = page.locator('a[href*="app.kairocareer.app/login"]').first();
  await link.hover(); await page.waitForTimeout(250);
  const t0 = Date.now();
  await Promise.all([page.waitForURL(/\/login/, { waitUntil: "commit" }), link.click()]);
  await page.locator("h1").first().waitFor();
  const h1 = Date.now() - t0;
  const n = await page.evaluate(() => { const n = performance.getEntriesByType("navigation")[0]; const r = Math.round; return { connect: r(n.connectEnd - n.connectStart), ttfb: r(n.responseStart - n.startTime), domInteractive: r(n.domInteractive - n.startTime) }; });
  rows.push({ hint, ...n, h1 }); await ctx.close(); rmSync(dir, { recursive: true, force: true });
}
console.table(rows);
const med = (h, k) => { const a = rows.filter((r) => r.hint === h).map((r) => r[k]).sort((x, y) => x - y); return a[Math.floor(a.length / 2)]; };
for (const h of ["none", "static"]) console.log(h, JSON.stringify({ connect: med(h, "connect"), ttfb: med(h, "ttfb"), domInteractive: med(h, "domInteractive"), clic_h1: med(h, "h1") }));
