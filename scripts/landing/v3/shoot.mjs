// Captures de la maquette v3 : 1440×900, 1920×1080, 390×844 (viewport + page entière), 3 captures au scroll (1440), reduced-motion.
// Chrome local headless GPU (WebGL réel). Usage : node shoot.mjs [--out mockups/landing/v3/shots]
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { mkdir, writeFile } from "node:fs/promises";
const require = createRequire(import.meta.url);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../../..");
export const V3 = path.join(ROOT, "mockups/landing/v3");
const puppeteer = require(path.join(ROOT, "scripts/render-object/node_modules/puppeteer-core"));
export const CHROME = process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
export const VIEWPORTS = [
  { name: "1440", width: 1440, height: 900 },
  { name: "1920", width: 1920, height: 1080 },
  { name: "390", width: 390, height: 844, mobile: true },
];
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export async function launch() {
  return puppeteer.launch({ executablePath: CHROME, headless: true, args: ["--hide-scrollbars", "--enable-gpu-rasterization", "--ignore-gpu-blocklist", "--use-angle=metal"] });
}
export async function openPage(browser, vp, { dpr = 1, reducedMotion = false, collect, file = "index.html" } = {}) {
  const page = await browser.newPage();
  await page.setViewport({ width: vp.width, height: vp.height, deviceScaleFactor: dpr, isMobile: !!vp.mobile, hasTouch: !!vp.mobile });
  if (reducedMotion) await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
  if (collect) {
    page.on("console", (m) => collect.console.push({ type: m.type(), text: m.text() }));
    page.on("pageerror", (e) => collect.console.push({ type: "pageerror", text: String(e) }));
    page.on("requestfailed", (r) => collect.failed.push(r.url()));
    page.on("response", (r) => { if (r.status() >= 400) collect.failed.push(`${r.status()} ${r.url()}`); });
  }
  await page.goto(pathToFileURL(path.join(V3, file)).href, { waitUntil: "load" });
  await page.evaluate(async () => { await document.fonts.ready; await Promise.all([...document.images].map((im) => im.decode().catch(() => {}))); });
  await page.waitForFunction(() => { const s = document.getElementById("stele"); return !s || s.classList.contains("is-live") || s.classList.contains("is-fallback"); }, { timeout: 15000 }).catch(() => {});
  await sleep(reducedMotion ? 300 : 1400);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  return page;
}
export async function scrollTo(page, y) {
  await page.evaluate((y) => window.scrollTo({ top: y, behavior: "instant" }), y);
  await sleep(150);
  await page.evaluate(() => { window.ScrollTrigger && window.ScrollTrigger.update(); });
  await sleep(1100);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}
async function main() {
  const args = process.argv.slice(2);
  const outIdx = args.indexOf("--out");
  const out = path.resolve(ROOT, outIdx >= 0 ? args[outIdx + 1] : "mockups/landing/v3/shots");
  await mkdir(out, { recursive: true });
  const browser = await launch();
  const report = {};
  try {
    for (const vp of VIEWPORTS) {
      const collect = { console: [], failed: [] };
      const page = await openPage(browser, vp, { collect });
      await page.screenshot({ path: path.join(out, `${vp.name}.png`), captureBeyondViewport: false });
      if (vp.name === "1440") {
        // zoom 2× de la stèle (gate « pierre crédible en zoom 2× »)
        const box = await page.evaluate(() => { const r = document.getElementById("stele").getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width, height: r.height }; });
        const p2 = await openPage(browser, vp, { dpr: 2 });
        await p2.screenshot({ path: path.join(out, "1440-stele-2x.png"), clip: box, captureBeyondViewport: false });
        await p2.close();
        const H = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
        const stops = [Math.round(Math.min(H, 560)), Math.round(Math.min(H, 1500)), Math.round(Math.min(H, 2500))];
        for (let i = 0; i < stops.length; i++) {
          await scrollTo(page, stops[i]);
          await page.screenshot({ path: path.join(out, `1440-scroll-${i + 1}.png`), captureBeyondViewport: false });
        }
        await scrollTo(page, 0);
      }
      if (vp.name !== "1920") {
        await page.evaluate(() => { window.scrollTo(0, document.documentElement.scrollHeight); window.ScrollTrigger && window.ScrollTrigger.update(); });
        await sleep(1500);
        await page.evaluate(() => window.scrollTo(0, 0));
        await sleep(400);
        await page.screenshot({ path: path.join(out, `${vp.name}-full.png`), fullPage: true });
      }
      report[vp.name] = { console: collect.console.filter((c) => c.type === "error" || c.type === "pageerror" || c.type === "warning"), failed: collect.failed };
      await page.close();
      if (vp.name === "1440") {
        const p3 = await openPage(browser, vp, { reducedMotion: true });
        await p3.screenshot({ path: path.join(out, "1440-reduced.png"), captureBeyondViewport: false });
        await p3.close();
      }
      console.log(`✓ ${vp.name} — console erreurs/warnings: ${report[vp.name].console.length}, requêtes en échec: ${collect.failed.length}`);
    }
  } finally { await browser.close(); }
  await writeFile(path.join(out, "shoot-report.json"), JSON.stringify(report, null, 2));
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch((e) => { console.error(e); process.exit(1); });
