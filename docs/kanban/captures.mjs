// Captures « après » du tableau du Pipeline (données de démonstration), 1440 et 390.
//
//   cd app && npm run build && npx next start -p 3091        # sans .env.local : données de démonstration
//   PLAYWRIGHT=<…/playwright-core/index.mjs> node docs/kanban/captures.mjs docs/kanban/captures
//
// `PLAYWRIGHT` : le module à charger quand playwright-core n'est pas installé à côté (celui de
// `extension/node_modules` convient). Chrome installé sur la machine (canal « chrome »).
import { mkdirSync } from "node:fs";

const { chromium } = await import(process.env.PLAYWRIGHT ?? "playwright-core");
const OUT = process.argv[2] ?? "docs/kanban/captures";
const BASE = process.env.BASE ?? "http://localhost:3091";
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ channel: "chrome", headless: true });

async function open(page) {
  await page.goto(`${BASE}/pipeline`, { waitUntil: "networkidle" });
  await page.waitForSelector(".board .card");
  await page.waitForTimeout(900);
}
async function grab(page, card) {
  const b = await card.boundingBox();
  await page.mouse.move(b.x + b.width * 0.42, b.y + b.height * 0.4);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width * 0.42 + 9, b.y + b.height * 0.4 + 3, { steps: 3 });
}
async function over(page, col, dy) {
  const b = await page.locator(`[data-col="${col}"]`).boundingBox();
  await page.mouse.move(b.x + b.width / 2 + 10, b.y + dy, { steps: 12 });
}

{
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await open(page);
  await page.screenshot({ path: `${OUT}/apres-1440.png` });

  // La carte tenue en main, sa place d'origine vidée, l'emplacement ouvert dans Entretien.
  await grab(page, page.locator('[data-col="applied"] .card').first());
  await over(page, "interview", 250);
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/apres-1440-glisser.png` });
  await page.mouse.up();
  await page.waitForTimeout(600);

  // Limite d'en-cours atteinte (2/2, ambre) et colonne Offre repliée.
  await page.locator('[data-col="interview"] .col-more').click();
  await page.locator('[data-col="interview"] .col-menu input').fill("2");
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${OUT}/apres-1440-reglages.png` });
  await page.keyboard.press("Enter");
  await page.locator('[data-col="offer"] .col-more').click();
  await page.getByRole("button", { name: "Replier la colonne" }).click();
  await page.mouse.move(700, 600);
  await page.waitForTimeout(4500); // le message de dépose s'efface
  await page.screenshot({ path: `${OUT}/apres-1440-limite-repli.png` });

  // Couloirs par espace : tous les espaces sur un seul tableau.
  await page.getByRole("button", { name: /Couloirs/ }).click();
  await page.getByRole("menuitemradio", { name: "Par espace" }).click();
  await page.mouse.move(700, 600);
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/apres-1440-couloirs.png` });
  await page.close();
}
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  await open(page);
  await page.screenshot({ path: `${OUT}/apres-390.png` });
  // Deux bandes repliées, couloirs par espace, plus bas dans la page.
  await page.locator('[data-col="saved"] .col-fold').tap();
  await page.locator('[data-col="offer"] .col-fold').tap();
  await page.getByRole("button", { name: /Couloirs/ }).tap();
  await page.getByRole("menuitemradio", { name: "Par espace" }).tap();
  await page.waitForTimeout(250);
  await page.evaluate(() => document.querySelector(".board-scroll").scrollTo(0, 330));
  await page.waitForTimeout(250);
  await page.screenshot({ path: `${OUT}/apres-390-repli-couloirs.png` });
  await ctx.close();
}
await browser.close();
