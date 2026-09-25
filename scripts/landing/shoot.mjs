// Captures du hero avec puppeteer-core + le Chrome local (node_modules de scripts/render-object).
// Usage : node scripts/landing/shoot.mjs [--dpr 1] [--out mockups/landing/shots]
// Produit {1440,1920,390}.png (viewport, DPR 1) + variantes -full (page entière) et -2x (DPR 2, zoom).
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { mkdir } from "node:fs/promises";

const require = createRequire(import.meta.url);
const puppeteer = require("../render-object/node_modules/puppeteer-core");
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../..");
export const HERO = pathToFileURL(path.join(ROOT, "mockups/landing/hero.html")).href;
export const CHROME = process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
export const VIEWPORTS = [
  { name: "1440", width: 1440, height: 900 },
  { name: "1920", width: 1920, height: 1080 },
  { name: "390", width: 390, height: 844, mobile: true },
];

export async function launch() {
  return puppeteer.launch({
    executablePath: CHROME,
    headless: true,
    args: ["--hide-scrollbars"], // volontairement SANS --allow-file-access-from-files : mêmes règles qu'un double-clic
  });
}

export async function openHero(browser, vp, { dpr = 1, reducedMotion = false } = {}) {
  const page = await browser.newPage();
  await page.setViewport({ width: vp.width, height: vp.height, deviceScaleFactor: dpr, isMobile: !!vp.mobile, hasTouch: !!vp.mobile });
  if (reducedMotion) await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
  await page.goto(HERO, { waitUntil: "load" });
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all([...document.images].map((im) => im.decode().catch(() => {})));
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  });
  return page;
}

async function main() {
  const args = process.argv.slice(2);
  const out = path.resolve(ROOT, args.includes("--out") ? args[args.indexOf("--out") + 1] : "mockups/landing/shots");
  await mkdir(out, { recursive: true });
  const browser = await launch();
  try {
    for (const vp of VIEWPORTS) {
      const page = await openHero(browser, vp);
      await page.screenshot({ path: path.join(out, `${vp.name}.png`), clip: { x: 0, y: 0, width: vp.width, height: vp.height } });
      await page.screenshot({ path: path.join(out, `${vp.name}-full.png`), fullPage: true });
      await page.close();
      const page2 = await openHero(browser, vp, { dpr: 2 });
      await page2.screenshot({ path: path.join(out, `${vp.name}-2x.png`), clip: { x: 0, y: 0, width: vp.width, height: vp.height } });
      await page2.close();
      console.log(`✓ ${vp.name}: ${vp.width}×${vp.height} (+ -full, -2x)`);
    }
  } finally {
    await browser.close();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error(e); process.exit(1); });
}
