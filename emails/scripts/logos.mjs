// Logo des e-mails : verrouillage v9 (tuile + wordmark maison, app/public/logo) en PNG, jamais une police
// tierce. Rendu par Chromium (Playwright) à 3,5x, fond transparent, servi par l'app :
// app/public/logo/email/kairo-lockup-v1.png (affiché 96 × 27, `LOGO` dans src/tokens.ts). Un logo
// changé = un nouveau nom (-v2) : les e-mails déjà reçus gardent le leur.
import { readFileSync, mkdirSync } from "node:fs";
import { chromium } from "playwright";

const ROOT = new URL("../../", import.meta.url);
const OUT = new URL("app/public/logo/email/", ROOT);
mkdirSync(OUT, { recursive: true });
const wordmark = readFileSync(new URL("app/public/logo/kairo-wordmark.svg", ROOT), "utf8");
const inner = wordmark.replace(/^[\s\S]*?<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "").replace(/<title>.*?<\/title>/, "");

const PERIWINKLE = "#7688f0"; // --accent sombre : le wordmark sur la nuit des e-mails
const ACCENT = "#4852c7"; // accent-solid clair : la tuile reste lisible sur blanc ET sur nuit
// La tuile : glyphe blanc DESSINÉ (pas découpé) pour tenir sur n'importe quel fond, inversion comprise.
const tile = (x, y, s) => `<g transform="translate(${x},${y}) scale(${s})"><rect width="96" height="96" rx="22" fill="${ACCENT}"/>`
  + `<g fill="#ffffff"><circle cx="48" cy="25" r="8"/><rect x="43.5" y="39" width="9" height="12" rx="4.5"/><rect x="43.5" y="57" width="9" height="22" rx="4.5"/></g></g>`;

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -772.5 2834.5 795.0" style="color:${PERIWINKLE}" fill="currentColor">${tile(0, -772.5, 8.2812)}<g transform="translate(990.0,-97.5) scale(0.7400)">${inner}</g></svg>`;
const [w, h] = [96, Math.round((96 * 795) / 2834.5)];
const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 3.5 });
await page.setViewportSize({ width: w, height: h });
await page.setContent(`<html><body style="margin:0;background:transparent">${svg.replace("<svg ", `<svg width="${w}" height="${h}" `)}</body></html>`);
await page.screenshot({ path: new URL("kairo-lockup-v1.png", OUT).pathname, omitBackground: true });
console.log(`kairo-lockup-v1.png ${w}×${h} (3,5x)`);
await browser.close();
