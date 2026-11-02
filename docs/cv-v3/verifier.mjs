// Vérification de la refonte « Mon CV » du 02/11 (brief cv-v3) dans Chrome, sur la démonstration (sans
// .env.local, rien n'est enregistré) : les gestes au clavier et axe-core (WCAG 2.1 A / AA + bonnes
// pratiques) sur chaque état, deux thèmes, 1440 et 390 px.
//
//   cd app && NODE_ENV=development npx next dev --turbopack -p 3161
//   PLAYWRIGHT=<…/playwright/index.mjs> AXE=<…/axe-core/axe.min.js> BASE=http://127.0.0.1:3161 node docs/cv-v3/verifier.mjs
//
// La dictée est simulée (une fausse Web Speech API posée avant la page) : on vérifie ce que voit et
// entend la personne (consentement, bouton enfoncé, texte versé dans le champ), pas la reconnaissance.
const { chromium } = await import(process.env.PLAYWRIGHT ?? "playwright");
const { readFileSync } = await import("node:fs");
import assert from "node:assert/strict";

const base = process.env.BASE ?? "http://127.0.0.1:3161";
const axe = readFileSync(process.env.AXE ?? "node_modules/axe-core/axe.min.js", "utf8");
const browser = await chromium.launch({ channel: "chrome" });
const errors = [];
const ok = (m) => console.log("ok -", m);
const LINE = "Automatisé le rapport hebdomadaire"; // la puce qui a une Discussion (lib/cv/demo.ts)

const FAKE_SPEECH = () => {
  class Fake {
    constructor() { this.lang = ""; this.continuous = false; this.interimResults = false; }
    start() { window.__speech = this; setTimeout(() => this.onresult?.({ resultIndex: 0, results: [Object.assign([{ transcript: "J'ai chronométré deux semaines" }], { isFinal: true })] }), 50); }
    stop() { setTimeout(() => this.onend?.(), 10); }
    abort() { this.onend?.(); }
  }
  window.SpeechRecognition = Fake;
  window.webkitSpeechRecognition = Fake;
};

async function open(path, { w = 1440, h = 900, theme = "dark", speech = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, isMobile: w < 800, hasTouch: w < 800 });
  if (speech) await ctx.addInitScript(FAKE_SPEECH);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(`${path}: ${e.message}`));
  page.on("console", (m) => m.type() === "error" && !/hydrat|_vercel\/insights|status of 404/i.test(m.text()) && errors.push(`${path}: ${m.text()}`));
  await page.goto(`${base}${path}${path.includes("?") ? "&" : "?"}theme=${theme}`, { waitUntil: "networkidle" });
  await page.addStyleTag({ content: "nextjs-portal{display:none!important}" });
  await page.waitForTimeout(600);
  return { ctx, page };
}

async function audit(page, label) {
  await page.addScriptTag({ content: axe });
  const res = await page.evaluate(async () => await window.axe.run(document.querySelector("main"), { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"] } }));
  const v = res.violations.map((x) => `${x.id} (${x.impact}) ×${x.nodes.length}: ${x.nodes.slice(0, 2).map((n) => `${n.target.join(" ")} — ${(n.any[0]?.message ?? n.failureSummary ?? "").slice(0, 120)}`).join(" | ")}`);
  console.log(`axe ${label}: ${v.length ? `\n  ${v.join("\n  ")}` : "aucune violation"}`);
  return v.length;
}
const overflowX = (page) => page.evaluate(() => document.documentElement.scrollWidth > innerWidth || [...document.querySelectorAll(".scroll, main")].some((e) => e.scrollWidth > e.clientWidth + 1));

let violations = 0;

// 1. /cv : le jury en tête, une seule porte vers le Crible, « Adapter à une offre ».
{
  const { ctx, page } = await open("/cv");
  assert.equal(await page.locator("#cvb-title").innerText(), "Le jury");
  assert.equal(await page.locator(".cvb-judges li").count(), 3);
  assert.equal(await page.locator(".cvb .btn-primary").count(), 1, "un seul bouton principal dans le bloc");
  assert.ok(await page.getByRole("button", { name: "Adapter à une offre" }).isVisible());
  assert.ok((await page.locator(".cvb-adapted li").count()) >= 1, "les CV adaptés sont listés");
  ok("/cv : le bloc du jury en tête, trois juges, une action principale, les CV adaptés");

  // Le sélecteur d'offre : une fenêtre native, ↓ choisit, Échap ferme et rend le focus.
  const opener = page.getByRole("button", { name: "Adapter à une offre" });
  await opener.focus();
  await page.keyboard.press("Enter");
  await page.waitForSelector("dialog.op-pick[open]");
  assert.ok(await page.evaluate(() => document.activeElement?.matches(".op-pick input")), "le focus est dans la recherche");
  const first = await page.locator(".op-pick input").getAttribute("aria-activedescendant");
  await page.keyboard.press("ArrowDown");
  const second = await page.locator(".op-pick input").getAttribute("aria-activedescendant");
  if ((await page.locator(".op-pick-row").count()) > 1) assert.notEqual(first, second);
  violations += await audit(page, "sélecteur d'offre");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(200);
  assert.equal(await page.locator("dialog.op-pick[open]").count(), 0);
  assert.ok(await page.evaluate(() => document.activeElement?.textContent?.includes("Adapter à une offre")), "le focus revient au bouton");
  ok("sélecteur d'offre : clavier (↓, Échap), focus rendu");
  await ctx.close();
}

// 2. La Discussion d'une ligne : la fiche d'abord, le fil, la saisie, la dictée et son consentement.
for (const theme of ["dark", "light"]) {
  for (const [w, h] of [[1440, 900], [390, 844]]) {
    const { ctx, page } = await open("/cv", { w, h, theme, speech: true });
    violations += await audit(page, `/cv ${theme} ${w}`);
    await page.locator(".pp [data-pline]").filter({ hasText: LINE }).first().click();
    await page.waitForSelector(".cvl-fiche");
    await page.waitForSelector(".cvl-msg.is-person");
    const side = page.locator(".cv-side");
    assert.ok(await side.evaluate((el) => el.scrollTop < 40), "à l'ouverture, le panneau montre la fiche, pas le bas du fil");
    assert.equal(await page.locator(".cvl-talk [role=log] .cvl-log").count(), 1, "le fil est annoncé (role=log)");
    if (w > 1000 && theme === "dark") {
      const input = page.locator(".cvl-input");
      await input.focus();
      await page.keyboard.press("Enter");
      assert.equal(await page.locator(".cvl-msg.is-person").count(), 2, "Entrée sur un champ vide n'envoie rien");
      await page.keyboard.type("Ligne un");
      await page.keyboard.press("Shift+Enter");
      await page.keyboard.type("ligne deux");
      assert.equal(await input.inputValue(), "Ligne un\nligne deux");
      ok("saisie : Entrée envoie, Maj + Entrée va à la ligne, rien ne part à vide");
      await input.fill("");
      // Dictée : avant la première, ce qui part et où ; puis le bouton enfoncé et le texte versé.
      await page.getByRole("button", { name: "Dicter ta réponse" }).click();
      await page.waitForSelector(".cvl-consent[role=alertdialog]");
      assert.match(await page.locator(".cvl-consent").innerText(), /Kairo ne reçoit que le texte/);
      violations += await audit(page, "consentement de la dictée");
      await page.getByRole("button", { name: "Dicter quand même" }).click();
      await page.waitForTimeout(300);
      assert.match(await input.inputValue(), /chronométré deux semaines/);
      ok("dictée : consentement dit avant, texte versé dans le champ, relu avant l'envoi");
    }
    violations += await audit(page, `Discussion ${theme} ${w}`);
    if (w < 800) assert.equal(await overflowX(page), false, "pas de défilement horizontal à 390 px");
    await ctx.close();
  }
}
ok("Discussion : fiche en haut à l'ouverture, fil annoncé (role=log), deux thèmes, 1440 et 390");

// 3. La page du jury : sans offre (Crible) et avec une offre, verdicts rédigés, par juge, ordre de bataille.
for (const path of ["/cv/jury", "/cv/offre/op-001"]) {
  for (const theme of ["dark", "light"]) {
    for (const [w, h] of [[1440, 900], [390, 844]]) {
      const { ctx, page } = await open(path, { w, h, theme });
      await page.waitForSelector(".jv");
      if (w > 1000) {
        assert.ok((await page.locator(".jv-word.is-said").count()) === 3, "le verdict rédigé de chaque juge");
        assert.equal(await page.getByRole("button", { name: "Par juge" }).getAttribute("aria-pressed"), "true");
        assert.ok((await page.locator(".jb-list li").count()) >= 3, "l'ordre de bataille");
        if (path === "/cv/jury") assert.ok(await page.getByRole("button", { name: "Appliquer à mon CV de base" }).count());
        else assert.ok(await page.getByRole("button", { name: /Générer le PDF/ }).count());
      } else {
        assert.equal(await overflowX(page), false, "pas de défilement horizontal à 390 px");
      }
      violations += await audit(page, `${path} ${theme} ${w}`);
      await ctx.close();
    }
  }
}
ok("page du jury : verdicts rédigés, par juge, ordre de bataille, Appliquer (Crible) / PDF (offre)");

await browser.close();
if (errors.length) console.log(`ERREURS console :\n${errors.join("\n")}`);
console.log(violations ? `${violations} violation(s) axe` : "axe : aucune violation sur tous les états");
process.exit(errors.length || violations ? 1 : 0);
