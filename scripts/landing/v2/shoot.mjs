// Captures des maquettes v2 : 1440×900, 1920×1080, 390×844 (viewport + page entière), captures en cours de scroll
// pour les pages à ScrollTrigger, et une capture prefers-reduced-motion. Chrome local, headless GPU (WebGL réel).
// Usage : node scripts/landing/v2/shoot.mjs [01-stele.html …] [--out mockups/landing/v2/shots]
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { mkdir, writeFile, readdir } from "node:fs/promises";

const require = createRequire(import.meta.url);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../../..");
const V2 = path.join(ROOT, "mockups/landing/v2");
const puppeteer = require(path.join(ROOT, "scripts/render-object/node_modules/puppeteer-core"));
export const CHROME = process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
export const VIEWPORTS = [
  { name: "1440", width: 1440, height: 900 },
  { name: "1920", width: 1920, height: 1080 },
  { name: "390", width: 390, height: 844, mobile: true },
];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function launch() {
  return puppeteer.launch({
    executablePath: CHROME,
    headless: true,
    args: ["--hide-scrollbars", "--enable-gpu-rasterization", "--ignore-gpu-blocklist", "--use-angle=metal"],
  });
}

export async function openPage(browser, file, vp, { dpr = 1, reducedMotion = false, collect } = {}) {
  const page = await browser.newPage();
  await page.setViewport({ width: vp.width, height: vp.height, deviceScaleFactor: dpr, isMobile: !!vp.mobile, hasTouch: !!vp.mobile });
  if (reducedMotion) await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
  if (collect) {
    page.on("console", (m) => collect.console.push({ type: m.type(), text: m.text() }));
    page.on("pageerror", (e) => collect.console.push({ type: "pageerror", text: String(e) }));
    page.on("requestfailed", (r) => collect.failed.push(r.url()));
    page.on("response", (r) => { if (r.status() >= 400) collect.failed.push(`${r.status()} ${r.url()}`); });
  }
  await page.goto(pathToFileURL(path.join(V2, file)).href, { waitUntil: "load" });
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all([...document.images].map((im) => im.decode().catch(() => {})));
  });
  // Stèle 3D : attendre la première image (ou le repli), puis le fondu.
  await page.waitForFunction(() => { const s = document.querySelector(".stele"); return !s || s.classList.contains("is-live") || s.classList.contains("is-fallback") || s.classList.contains("is-static"); }, { timeout: 15000 }).catch(() => {});
  await sleep(reducedMotion ? 300 : 900);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  return page;
}

async function scrollTo(page, y) {
  await page.evaluate((y) => window.scrollTo({ top: y, behavior: "instant" }), y);
  await sleep(120);
  await page.evaluate(() => { window.ScrollTrigger && window.ScrollTrigger.update(); });
  await sleep(900);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

async function main() {
  const args = process.argv.slice(2);
  const outIdx = args.indexOf("--out");
  const out = path.resolve(ROOT, outIdx >= 0 ? args[outIdx + 1] : "mockups/landing/v2/shots");
  const files = args.filter((a) => a.endsWith(".html"));
  const pages = files.length ? files : (await readdir(V2)).filter((f) => /^\d\d-.*\.html$/.test(f)).sort();
  await mkdir(out, { recursive: true });
  const browser = await launch();
  const report = {};
  try {
    for (const file of pages) {
      const stem = file.replace(/\.html$/, "");
      report[stem] = {};
      for (const vp of VIEWPORTS) {
        const collect = { console: [], failed: [] };
        const page = await openPage(browser, file, vp, { collect });
        await page.screenshot({ path: path.join(out, `${stem}-${vp.name}.png`), captureBeyondViewport: false });
        const hasST = await page.evaluate(() => !!window.ScrollTrigger);
        const fractions = await page.evaluate(() => (document.body.dataset.scrollShots || "").split(",").map(Number).filter((n) => n > 0));
        if (hasST && vp.name !== "1920") {
          const H = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
          const fr = fractions.length ? fractions : [0.12, 0.28, 0.5];
          for (let i = 0; i < fr.length; i++) {
            await scrollTo(page, Math.round(fr[i] > 1 ? Math.min(H, fr[i]) : H * fr[i]));
            await page.screenshot({ path: path.join(out, `${stem}-${vp.name}-scroll-${i + 1}.png`), captureBeyondViewport: false });
          }
          await scrollTo(page, 0);
        }
        if (vp.name !== "1920") {
          // Page entière : on force les ScrollTriggers en fin de course pour que rien ne soit masqué.
          await page.evaluate(() => { if (window.ScrollTrigger) { window.scrollTo(0, document.documentElement.scrollHeight); window.ScrollTrigger.update(); } });
          await sleep(hasST ? 1200 : 100);
          await page.evaluate(() => window.scrollTo(0, 0));
          await sleep(300);
          await page.screenshot({ path: path.join(out, `${stem}-${vp.name}-full.png`), fullPage: true });
        }
        report[stem][vp.name] = { console: collect.console.filter((c) => c.type === "error" || c.type === "pageerror" || c.type === "warning"), failed: collect.failed };
        await page.close();
        if (vp.name === "1440") {
          const p2 = await openPage(browser, file, vp, { reducedMotion: true });
          await p2.screenshot({ path: path.join(out, `${stem}-1440-reduced.png`), captureBeyondViewport: false });
          await p2.close();
        }
        console.log(`✓ ${stem} ${vp.name} — console erreurs/warnings: ${report[stem][vp.name].console.length}, requêtes en échec: ${collect.failed.length}`);
      }
    }
  } finally {
    await browser.close();
  }
  await writeFile(path.join(out, "shoot-report.json"), JSON.stringify(report, null, 2));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error(e); process.exit(1); });
}
