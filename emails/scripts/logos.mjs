// Logos des e-mails : PNG tirés du wordmark maison v9 (app/public/logo), jamais une police tierce.
// Rendu par Chromium (Playwright) à 3x, fond transparent. Sortie : mockups/emails/assets/.
import { readFileSync, mkdirSync } from "node:fs";
import { chromium } from "playwright";

const ROOT = new URL("../../", import.meta.url);
const OUT = new URL("mockups/emails/assets/", ROOT);
mkdirSync(OUT, { recursive: true });
const wordmark = readFileSync(new URL("app/public/logo/kairo-wordmark.svg", ROOT), "utf8");
const inner = wordmark.replace(/^[\s\S]*?<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "").replace(/<title>.*?<\/title>/, "");

const INK = { ink: "#15151d", light: "#eff0f3", accent: "#4852c7", periwinkle: "#7688f0" };
const ACCENT = "#4852c7"; // accent-solid clair : la tuile reste lisible sur blanc ET sur nuit
// La tuile : glyphe blanc DESSINÉ (pas découpé) pour tenir sur n'importe quel fond, inversion comprise.
const tile = (x, y, s) => `<g transform="translate(${x},${y}) scale(${s})"><rect width="96" height="96" rx="22" fill="${ACCENT}"/>`
  + `<g fill="#ffffff"><circle cx="48" cy="25" r="8"/><rect x="43.5" y="39" width="9" height="12" rx="4.5"/><rect x="43.5" y="57" width="9" height="22" rx="4.5"/></g></g>`;

const svgs = {};
for (const [name, color] of Object.entries(INK)) {
  svgs[`wordmark-${name}`] = { w: 2492.5, h: 769.3, body: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -759.6 2492.5 769.3" style="color:${color}" fill="currentColor">${inner}</svg>` };
  // Verrouillage : tuile 96 → hauteur du wordmark, espace = 0,4 tuile.
  svgs[`lockup-${name}`] = { w: 2834.5, h: 795, body: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -772.5 2834.5 795.0" style="color:${color}" fill="currentColor">${tile(0, -772.5, 8.2812)}<g transform="translate(990.0,-97.5) scale(0.7400)">${inner}</g></svg>` };
}
svgs.mark = { w: 96, h: 96, body: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96">${tile(0, 0, 1)}</svg>` };

const SIZES = { wordmark: 92, lockup: 112, mark: 32 }; // largeur d'affichage en px CSS
const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 3 });
for (const [name, s] of Object.entries(svgs)) {
  const w = SIZES[name.split("-")[0]];
  const h = Math.round((w * s.h) / s.w);
  await page.setViewportSize({ width: w, height: h });
  await page.setContent(`<html><body style="margin:0;background:transparent">${s.body.replace("<svg ", `<svg width="${w}" height="${h}" `)}</body></html>`);
  await page.screenshot({ path: new URL(`${name}.png`, OUT).pathname, omitBackground: true });
  console.log(`${name}.png ${w}×${h} (3x)`);
}
await browser.close();
