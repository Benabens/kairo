// REMPLACÉ le 02/11 par docs/cv-v3/verifier.mjs : la fiche en trois onglets (Raconter · Questions · Pièges)
// a laissé place à la Discussion d'une ligne. Ce vérificateur ne vaut plus que pour une base SANS la
// migration 198 (l'ancienne fiche reste alors) ; la démonstration montre désormais la Discussion.
// Vérification de la page « Mon CV » (refonte du 28/10, choix de Ben dans le labo cv-ux) dans Chrome :
// chaque geste, sur les données de démonstration (sans .env.local, rien n'est enregistré).
//
//   cd app && NODE_ENV=development npx next dev --turbopack -p 3141
//   PLAYWRIGHT=<…/playwright/index.mjs> BASE=http://127.0.0.1:3141 node docs/cv-ux/verifier.mjs [--shots <dossier>]
//
// `PLAYWRIGHT` : le module à charger quand playwright n'est pas installé à côté. Chrome installé sur la
// machine (canal « chrome »). Les textes attendus sont ceux de `app/src/lib/cv/demo.ts`.
const { chromium } = await import(process.env.PLAYWRIGHT ?? "playwright");
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";

const base = process.env.BASE ?? "http://127.0.0.1:3141";
const shots = process.argv.includes("--shots") ? process.argv[process.argv.indexOf("--shots") + 1] : null;
if (shots) mkdirSync(shots, { recursive: true });
const browser = await chromium.launch({ channel: "chrome" });
const errors = [];
const ok = (m) => console.log("ok -", m);
const BULLET = "Automatisé le rapport hebdomadaire"; // la puce qui porte une proposition (demo.ts)

async function open(w = 1440, h = 900, theme = "dark", path = "/cv") {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: w < 800 ? 2 : 1, isMobile: w < 800, hasTouch: w < 800 });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  // Hors Vercel (`next start` en local), le script de Vercel Analytics répond 404 : ce n'est pas la page.
  page.on("console", (m) => m.type() === "error" && !/hydrat/i.test(m.text()) && !/_vercel\/insights|status of 404/.test(m.text()) && errors.push(m.text()));
  await page.goto(`${base}${path}${path.includes("?") ? "&" : "?"}theme=${theme}`, { waitUntil: "networkidle" });
  await page.waitForSelector(".pp [data-pline]");
  await page.addStyleTag({ content: "nextjs-portal{display:none!important}" });
  return { ctx, page };
}
const shot = async (page, name) => shots && page.screenshot({ path: `${shots}/${name}.png` });
const overflowX = (page) => page.evaluate(() => document.documentElement.scrollWidth > innerWidth || [...document.querySelectorAll(".scroll, main")].some((e) => e.scrollWidth > e.clientWidth + 1));

for (const theme of ["dark", "light"]) {
  const { ctx, page } = await open(1440, 900, theme);
  // 1. À l'arrivée : le CV en page A4, aucune fiche, la carte d'une phrase et ce qui est à relire.
  assert.equal(await page.locator(".cv-sheet").count(), 0);
  assert.equal(await page.locator(".cv-intro").count(), 1);
  assert.match(await page.locator(".cv-todo").innerText(), new RegExp(BULLET));
  assert.equal(await page.locator(".cv-head button").count(), 1, "une seule action en tête");
  assert.equal(await page.getByText("Rien encore").count(), 0);
  assert.ok((await page.locator(".pp-mark[data-tone=model]").count()) >= 1);
  await shot(page, `apres-${theme}-1440`);
  if (theme === "light") {
    await ctx.close();
    continue;
  }
  ok("arrivée : la page A4, pas de fiche, une seule action en tête, aucun « Rien encore »");

  // 2. Clic sur une ligne : sa fiche à droite, la ligne choisie, l'adresse suit.
  await page.locator(".pp [data-pline]").filter({ hasText: BULLET }).click();
  await page.waitForSelector(".cv-side .cv-sheet");
  assert.match(page.url(), /[?&]ligne=/);
  assert.match(await page.locator(".pp [data-selected]").innerText(), new RegExp(BULLET));
  // Pas de navigation : le focus reste sur la ligne cliquée (au clavier, ↑ ↓ continuent dans la page).
  await page.waitForTimeout(400);
  assert.ok(await page.evaluate(() => document.activeElement?.matches(".pp-line")), "le focus reste sur la ligne");
  ok("clic sur une ligne : sa fiche s'ouvre à droite, le focus reste sur la ligne");
  await shot(page, `apres-dark-1440-fiche`);

  // 3. Onglets : Raconter ouvert, le point « à relire », ← → passent d'un onglet à l'autre.
  const tabs = page.locator(".cv-tabs [role=tab]");
  assert.equal(await tabs.count(), 3);
  assert.equal(await tabs.nth(0).getAttribute("aria-selected"), "true");
  assert.ok((await page.locator(".cv-tabs .cv-tab-dot").count()) >= 1);
  await tabs.nth(0).focus();
  await page.keyboard.press("ArrowRight");
  assert.equal(await tabs.nth(1).getAttribute("aria-selected"), "true");
  assert.match(await page.locator("[role=tabpanel]:not([hidden])").innerText(), /Questions probables/);
  assert.doesNotMatch(await page.locator("[role=tabpanel]:not([hidden])").innerText(), /Ce que tu sais/);
  await page.keyboard.press("ArrowRight");
  assert.match(await page.locator("[role=tabpanel]:not([hidden])").innerText(), /Pièges/);
  assert.match(await page.locator("[role=tabpanel]:not([hidden])").innerText(), /À ne pas affirmer/);
  await shot(page, `apres-dark-1440-pieges`);
  // L'onglet reste ouvert d'une ligne à l'autre.
  await page.locator(".pp [data-pline]").filter({ hasText: "Carnet" }).click();
  await page.waitForFunction(() => /Carnet/.test(document.querySelector(".cv-side .cv-title")?.textContent ?? ""));
  assert.equal(await tabs.nth(2).getAttribute("aria-selected"), "true");
  await tabs.nth(0).click();
  ok("onglets : Raconter · Questions · Pièges, au clavier, gardés d'une ligne à l'autre");

  // 4. Échap ferme la fiche et rend le focus à la ligne ; ✕ aussi.
  await page.keyboard.press("Escape");
  await page.waitForSelector(".cv-side .cv-intro");
  assert.doesNotMatch(page.url(), /ligne=/);
  await page.waitForTimeout(400);
  assert.match(await page.evaluate(() => (document.activeElement?.matches(".pp-line") ? document.activeElement.textContent : "") ?? ""), /Carnet/);
  ok("Échap ferme la fiche, le focus revient à la ligne");

  // 5. Au clavier dans la page : ↓ puis Entrée ouvre la ligne suivante ; Échap dans un champ ne ferme pas.
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await page.waitForSelector(".cv-side .cv-sheet");
  assert.match(await page.locator(".cv-side .cv-title").innerText(), /Moteur d'appariement/);
  await page.locator(".cv-side textarea").first().focus();
  await page.keyboard.press("Escape");
  assert.equal(await page.locator(".cv-side .cv-sheet").count(), 1);
  await page.locator(".cv-side .cv-crumb-row .iconbtn").click();
  await page.waitForSelector(".cv-side .cv-intro");
  ok("clavier : ↓ Entrée ouvre la ligne, Échap dans un champ ne ferme rien, ✕ ferme");

  // 6. Exporter et Remplacer le CV : des menus au-dessus du document (↓, Échap rend le focus).
  await page.getByRole("button", { name: "Exporter" }).click();
  const menu = page.getByRole("menu", { name: "Exporter" });
  assert.deepEqual(await menu.getByRole("menuitem").allInnerTexts(), ["Imprimer ou PDF", "Copier pour un agent IA"]);
  await page.keyboard.press("ArrowDown");
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), "Copier pour un agent IA");
  await page.keyboard.press("Escape");
  assert.equal(await menu.count(), 0);
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), "Exporter");
  await page.getByRole("button", { name: "Remplacer le CV" }).click();
  await shot(page, `apres-dark-1440-menu`);
  await page.getByRole("menuitem", { name: "Coller le texte" }).click();
  await page.waitForSelector(".cv-paste textarea");
  assert.equal(await page.evaluate(() => document.activeElement?.tagName), "TEXTAREA");
  // Le découpage garde sa mise en page d'une colonne (sa racine s'appelle .cv-split).
  await page.locator(".cv-paste textarea").fill("FORMATION\nUniversité du Léman — BSc Informatique · Genève · 2024 – 2027\nEXPÉRIENCE\nAtelier Rhône — Analyste de données (stage)\n• Automatisé le rapport hebdomadaire");
  await page.getByRole("button", { name: "Découper ce texte" }).click();
  await page.waitForSelector("section.cv-split");
  assert.notEqual(await page.evaluate(() => getComputedStyle(document.querySelector("section.cv-split")).display), "grid");
  await shot(page, `apres-dark-1440-decoupage`);
  await page.getByRole("button", { name: "Annuler" }).click();
  await page.waitForSelector(".pp [data-pline]");
  // « Imprimer ou PDF » est un vrai lien.
  await page.getByRole("button", { name: "Exporter" }).click();
  assert.equal(await page.getByRole("menuitem", { name: "Imprimer ou PDF" }).evaluate((el) => el.tagName + " " + el.getAttribute("href")), "A /cv/imprimer?theme=light");
  await page.keyboard.press("Escape");
  ok("Exporter et Remplacer le CV : menus au clavier, collage au focus, découpage d'une colonne, impression en vrai lien");
  assert.equal(await overflowX(page), false);
  await ctx.close();
}

// 7. Téléphone : la fiche monte du bas, la ligne reste visible au-dessus, rien ne déborde.
for (const theme of ["dark", "light"]) {
  const { ctx, page } = await open(390, 844, theme);
  assert.equal(await overflowX(page), false);
  assert.equal(await page.locator(".cv-side").isVisible(), false);
  await shot(page, `apres-${theme}-390`);
  await page.locator(".pp [data-pline]").filter({ hasText: BULLET }).click();
  await page.waitForSelector(".cv-side .cv-sheet");
  await page.waitForTimeout(400);
  const pos = await page.evaluate(() => ({ side: getComputedStyle(document.querySelector(".cv-side")).position, line: document.querySelector(".pp [data-selected]").getBoundingClientRect().top, sheet: document.querySelector(".cv-side").getBoundingClientRect().top }));
  assert.equal(pos.side, "sticky");
  assert.ok(pos.line >= 0 && pos.line < pos.sheet, `la ligne (${pos.line}) reste au-dessus de la fiche (${pos.sheet})`);
  assert.equal(await overflowX(page), false);
  await shot(page, `apres-${theme}-390-fiche`);
  await ctx.close();
}
ok("téléphone : la fiche monte du bas, la ligne reste visible, rien ne déborde (deux thèmes)");

assert.deepEqual(errors, [], `erreurs de la page : ${errors.join(" | ")}`);
ok("aucune erreur dans la console");
await browser.close();
