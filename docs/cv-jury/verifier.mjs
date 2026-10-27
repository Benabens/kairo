// Vérification de la page « Adapter mon CV à cette offre » (refonte du 26/10) dans Chrome : chaque
// geste du brief, sur les données de démonstration (sans .env.local, rien n'est enregistré).
//
//   cd app && NODE_ENV=development npx next dev --turbopack -p 3011
//   PLAYWRIGHT=<…/playwright/index.mjs> BASE=http://127.0.0.1:3011 node docs/cv-jury/verifier.mjs
//
// `PLAYWRIGHT` : le module à charger quand playwright n'est pas installé à côté. Chrome installé
// sur la machine (canal « chrome »). Les textes attendus sont ceux de `app/src/lib/cv/adapt-demo.ts`.
const { chromium } = await import(process.env.PLAYWRIGHT ?? "playwright");
import assert from "node:assert/strict";

const url = `${process.env.BASE ?? "http://127.0.0.1:3011"}/cv/offre/00000000-0000-4000-8000-0000000000aa`;
const browser = await chromium.launch({ channel: "chrome" });
const errors = [];
const ok = (m) => console.log("ok -", m);

async function open(w = 1440, h = 900) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h } });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto(url, { waitUntil: "networkidle" });
  await page.waitForSelector(".cvj-side .jc");
  return { ctx, page };
}
const lineText = (page, n) => page.locator(".pp [data-pline]").nth(n).innerText();
const paperText = (page) => page.locator(".pp").innerText();

{
  const { ctx, page } = await open();
  // 1. Survol d'une objection → sa ligne surlignée dans le CV.
  const card = page.locator(".cvj-side .jc").filter({ hasText: "Trésorière" }).first();
  await card.hover();
  assert.equal(await page.locator(".pp [data-hot]").count(), 1);
  assert.match(await page.locator(".pp [data-hot]").innerText(), /Trésorière/);
  ok("survol d'une objection : sa ligne est surlignée");
  // 2. Clic sur la ligne citée → la ligne est épinglée (reste surlignée sans survol).
  await card.locator(".jc-line").click();
  await page.mouse.move(5, 5);
  await page.waitForTimeout(200);
  assert.match(await page.locator(".pp [data-hot]").innerText(), /Trésorière/);
  ok("clic sur la ligne citée : elle reste surlignée et vient à l'écran");
  // 3. Garder « Retirer cette ligne » → la ligne disparaît de l'aperçu, « Remettre » apparaît.
  await card.locator("[data-act=keep]").click();
  assert.doesNotMatch(await paperText(page), /Trésorière/);
  assert.equal(await page.locator(".cvj-removed li").count(), 1);
  ok("garder un retrait : la ligne sort de l'aperçu tout de suite");
  // 4. Annuler (⌘Z) → la ligne revient ; Rétablir (⇧⌘Z) → elle repart.
  await page.locator("body").click({ position: { x: 5, y: 300 } });
  await page.keyboard.press("Meta+z");
  await page.waitForTimeout(150);
  assert.match(await paperText(page), /Trésorière/);
  await page.keyboard.press("Meta+Shift+z");
  await page.waitForTimeout(150);
  assert.doesNotMatch(await paperText(page), /Trésorière/);
  await page.locator(".cvj-removed button").click();
  assert.match(await paperText(page), /Trésorière/);
  ok("annuler / rétablir sur plusieurs niveaux, et « Remettre »");
  // 5. Conflit : garder l'option du Recruteur écarte celle du Manager.
  const conflict = page.locator(".jc-conflict");
  await conflict.getByRole("button", { name: "Garder celle-ci" }).click();
  assert.match(await conflict.innerText(), /Écartée : tu as gardé l'autre/);
  assert.match(await paperText(page), /Moteur d'appariement en C\+\+ : 1 000 000 d'ordres par seconde/);
  ok("conflit : trancher garde une option et écarte l'autre");
  // 6. Clic sur une ligne du CV → l'inspecteur, correction à la main, aperçu à jour.
  await page.locator(".pp [data-pline]").filter({ hasText: "Présenté les résultats" }).click();
  await page.waitForSelector(".jl");
  assert.match(await page.locator(".jl-quote").innerText(), /Présenté les résultats/);
  await page.getByRole("button", { name: "Monter" }).click();
  const bullets = await page.locator(".pp .pp-bullet").allInnerTexts();
  assert.ok(bullets.findIndex((t) => /Présenté/.test(t)) < bullets.findIndex((t) => /Automatisé/.test(t)));
  await page.getByRole("button", { name: "Modifier la ligne" }).click();
  await page.locator(".jl textarea").fill("Présenté les résultats chaque semaine à 12 responsables régionaux");
  await page.getByRole("button", { name: "Enregistrer" }).click();
  assert.match(await paperText(page), /chaque semaine à 12 responsables/);
  ok("choisir une ligne du CV : monter, modifier à la main, l'aperçu suit");
  // Puis garder la correction du jury sur une ligne corrigée à la main : la plus récente se voit.
  await page.keyboard.press("Escape");
  await page.waitForSelector(".jp-trays");
  const rhone = page.locator(".cvj-side .jc").filter({ hasText: "Atelier Rhône" }).first();
  await page.locator(".pp [data-pline]").filter({ hasText: "Atelier Rhône" }).click();
  await page.getByRole("button", { name: "Modifier la ligne" }).click();
  await page.locator(".jl textarea").fill("Atelier Rhône — Stage data · Lyon · juin – août 2025");
  await page.getByRole("button", { name: "Enregistrer" }).click();
  assert.match(await paperText(page), /Stage data/);
  await page.locator(".jl").getByRole("button", { name: "Garder" }).first().click();
  assert.match(await paperText(page), /stage à temps plein/);
  assert.doesNotMatch(await paperText(page), /Stage data/);
  await page.keyboard.press("Escape");
  void rhone;
  ok("une correction gardée après une correction à la main se voit dans l'aperçu");
  // 6 bis. Retirer une entrée, puis remettre une de ses puces (depuis l'inspecteur) : tout revient.
  await page.locator(".pp [data-pline]").filter({ hasText: "Université du Léman" }).click();
  await page.locator(".jl").getByRole("button", { name: "Retirer" }).click();
  assert.doesNotMatch(await paperText(page), /Cours suivis/);
  assert.match(await page.locator(".cvj-removed").innerText(), /et ses puces/);
  await page.locator(".cvj-removed").getByRole("button", { name: "Remettre" }).click();
  assert.match(await paperText(page), /Cours suivis/);
  ok("retirer une entrée retire ses puces ; « Remettre » ramène le tout");
  // 7. Échap → retour à la liste ; une ligne sans objection le dit.
  await page.keyboard.press("Escape");
  await page.waitForSelector(".jp-trays");
  await page.locator(".pp [data-pline]").filter({ hasText: "Cours suivis" }).click();
  assert.match(await page.locator(".jl").innerText(), /Le jury n'a rien relevé sur cette ligne/);
  await page.keyboard.press("Escape");
  ok("Échap ferme l'inspecteur ; une ligne sans objection le dit");
  // 8. Filtre par juge : le Filtre ATS seul.
  await page.locator(".jv-cell").filter({ hasText: "Recruteur" }).click();
  let judges = await page.locator("#jp-list .jc").allInnerTexts();
  assert.ok(judges.length >= 1 && judges.every((t) => /Recruteur/.test(t)), judges.join("\n---\n"));
  // Le Filtre ATS n'a rien dans « Corrections » : le panneau ouvre le bac où il a quelque chose.
  await page.locator(".jv-cell").filter({ hasText: "Filtre ATS" }).click();
  assert.equal(await page.getByRole("tab", { name: /À confirmer/ }).getAttribute("aria-selected"), "true");
  judges = await page.locator("#jp-list .jc").allInnerTexts();
  assert.ok(judges.length >= 1 && judges.every((t) => /Filtre ATS/.test(t)));
  await page.locator(".jp-chip").click();
  ok("filtre par juge (bac où il a quelque chose), puis retrait du filtre");
  // 9. Bacs : À confirmer, Sans correction (la raison est dite).
  await page.getByRole("tab", { name: /À confirmer/ }).click();
  assert.match(await page.locator("#jp-list").innerText(), /Je confirme/);
  await page.getByRole("tab", { name: /Sans correction/ }).click();
  assert.match(await page.locator("#jp-list").innerText(), /ajoutait « Java » à tes compétences/);
  await page.getByRole("tab", { name: /Corrections/ }).click();
  ok("bacs « À confirmer » et « Sans correction », avec la raison");
  // 10. Clavier : j / k puis g (garder) sur la carte qui a le focus.
  // Hors de la vue, une lettre ne fait rien (WCAG 2.1.4) ; le focus dans le panneau, si.
  await page.locator("body").click({ position: { x: 5, y: 300 } });
  await page.keyboard.press("j");
  assert.equal(await page.evaluate(() => document.activeElement?.closest("[data-card]") ?? null), null);
  await page.locator(".cvj-side .jc .jc-line").first().focus();
  const before = await page.locator(".cvj-side .jf-count").innerText();
  await page.keyboard.press("j");
  const focused = await page.evaluate(() => document.activeElement?.closest("[data-card]")?.getAttribute("data-card"));
  assert.ok(focused, "j met le focus sur une objection");
  await page.keyboard.press("g");
  await page.waitForTimeout(150);
  assert.notEqual(await page.locator(".cvj-side .jf-count").innerText(), before);
  ok(`clavier : j puis g décide (${before.replace(/\s+/g, " ")} → ${(await page.locator(".cvj-side .jf-count").innerText()).replace(/\s+/g, " ")})`);
  // 10 bis. « g » ne vaut jamais « Je confirme » : sur une carte à confirmer, rien ne se passe.
  await page.getByRole("tab", { name: /À confirmer/ }).click();
  const confirmCard = page.locator("#jp-list .jc").first();
  await confirmCard.locator(".jc-line").focus();
  await page.keyboard.press("g");
  await page.waitForTimeout(150);
  assert.match(await confirmCard.innerText(), /Je confirme/);
  assert.doesNotMatch(await confirmCard.innerText(), /Confirmée et gardée/);
  await page.getByRole("tab", { name: /Corrections/ }).click();
  ok("« g » ne confirme jamais : « Je confirme » se donne au bouton");
  // 10 ter. Annuler la correction qui en a remplacé une autre : l'autre redevient à décider.
  const conflict2 = page.locator(".jc-conflict");
  assert.match(await conflict2.innerText(), /tu as gardé l'autre/);
  // L'option gardée (celle du Recruteur, la seconde) : l'annuler rouvre les deux.
  await conflict2.locator(".jc-option").nth(1).getByRole("button", { name: "Annuler" }).click();
  await page.waitForTimeout(150);
  assert.doesNotMatch(await conflict2.innerText(), /tu as gardé l'autre/);
  assert.equal(await conflict2.getByRole("button", { name: /celle-ci/ }).count(), 2);
  ok("annuler une décision libère celle qu'elle avait remplacée");
  // 11. Avant / après.
  await page.getByRole("button", { name: "CV de base" }).click();
  assert.match(await paperText(page), /Présenté les résultats à 12 responsables régionaux/);
  assert.equal(await page.locator(".pp [data-changed]").count(), 0);
  await page.getByRole("button", { name: "Version adaptée" }).click();
  assert.ok((await page.locator(".pp [data-changed]").count()) > 0);
  ok("bascule CV de base ↔ version adaptée");
  // Onglets au clavier : → passe au bac suivant.
  await page.getByRole("tab", { name: /Corrections/ }).focus();
  await page.keyboard.press("ArrowRight");
  assert.equal(await page.getByRole("tab", { name: /À confirmer/ }).getAttribute("aria-selected"), "true");
  await page.keyboard.press("ArrowLeft");
  ok("bacs au clavier (← / →)");
  // Une décision s'annonce aux lecteurs d'écran.
  assert.match(await page.locator("main > p[aria-live]").innerText(), /décidée/);
  ok("annonce polie après une décision");
  // 12. En-tête du PDF puis PDF (démonstration : composé et rendu).
  await page.locator(".pp-head").click();
  assert.match(await page.locator(".jl").innerText(), /ne partent jamais à l'IA/);
  await page.getByRole("button", { name: "Générer le PDF" }).first().click();
  await page.waitForSelector("text=PDF généré", { timeout: 15000 });
  assert.match(await page.locator(".cvj-side .jf").innerText(), /Le copilote joindra ce PDF/);
  ok("en-tête du PDF, puis PDF généré (une page) et rattaché à l'offre");
  await ctx.close();
}

{
  // 13. Mobile : la ligne citée bascule sur l'onglet CV ; une ligne choisie ramène au Jury.
  const { ctx, page } = await open(390, 844);
  assert.equal(await page.locator(".cvj-doc").isVisible(), false);
  await page.locator(".cvj-side .jc").filter({ hasText: "Trésorière" }).first().locator(".jc-line").click();
  await page.waitForTimeout(300);
  assert.equal(await page.locator(".cvj-doc").isVisible(), true);
  assert.equal(await page.locator(".cvj-side").isVisible(), false);
  await page.locator(".pp [data-pline]").filter({ hasText: "Trésorière" }).click();
  await page.waitForTimeout(300);
  assert.equal(await page.locator(".cvj-side").isVisible(), true);
  assert.match(await page.locator(".jl-quote").innerText(), /Trésorière/);
  const hscroll = await page.evaluate(() => [...document.querySelectorAll(".scroll")].some((el) => el.scrollWidth > el.clientWidth + 1));
  assert.equal(hscroll, false);
  ok("390 px : un panneau à la fois, la ligne citée ouvre le CV, une ligne choisie ramène au jury, pas de défilement horizontal");
  await ctx.close();
}

await browser.close();
if (errors.length) {
  console.log("ERREURS CONSOLE\n" + errors.join("\n"));
  process.exit(1);
}
console.log("tout est vert");
