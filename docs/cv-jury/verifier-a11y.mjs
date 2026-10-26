// Accessibilité de la page « Adapter mon CV à cette offre » : axe-core (WCAG 2.1 A / AA et bonnes
// pratiques) sur chaque état — liste, conflit tranché, inspecteur, bac « À confirmer », onglet CV —,
// deux thèmes, 1440 et 390 px. Résultat du 26/10 : aucune violation.
//
//   PLAYWRIGHT=<…/playwright/index.mjs> AXE=<…/axe-core/axe.min.js> BASE=http://127.0.0.1:3011 node docs/cv-jury/verifier-a11y.mjs
const { chromium } = await import(process.env.PLAYWRIGHT ?? "playwright");
const { readFileSync } = await import("node:fs");
const axe = readFileSync(process.env.AXE ?? "node_modules/axe-core/axe.min.js", "utf8");
const url = `${process.env.BASE ?? "http://127.0.0.1:3011"}/cv/offre/00000000-0000-4000-8000-0000000000aa`;
const browser = await chromium.launch({ channel: "chrome" });
for (const theme of ["dark", "light"]) for (const [w, h] of [[1440, 900], [390, 844]]) for (const step of ["liste", "conflit-tranche", "inspecteur", "bac-confirmer", "cv-mobile"]) {
  if (step === "cv-mobile" && w > 1000) continue;
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  await page.goto(`${url}?theme=${theme}`, { waitUntil: "networkidle" });
  await page.waitForSelector(".cvj-side .jc");
  if (step === "conflit-tranche") { await page.locator(".jc-conflict").getByRole("button", { name: "Garder celle-ci" }).click(); await page.locator(".cvj-side [data-act=keep]").first().click(); }
  if (step === "inspecteur") { if (w < 1000) await page.locator("#cvj-tab-cv").click(); await page.locator(".pp [data-pline]").nth(3).click(); }
  if (step === "bac-confirmer") await page.getByRole("tab", { name: /À confirmer/ }).click();
  if (step === "cv-mobile") await page.locator("#cvj-tab-cv").click();
  await page.waitForTimeout(300);
  await page.addScriptTag({ content: axe });
  const res = await page.evaluate(async () => await window.axe.run(document.querySelector("main"), { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"] } }));
  const v = res.violations.map((x) => `${x.id} (${x.impact}) ×${x.nodes.length}: ${x.nodes.slice(0, 3).map((n) => n.target.join(" ") + " — " + (n.any[0]?.message ?? n.failureSummary ?? "").slice(0, 140)).join(" | ")}`);
  console.log(`${theme} ${w} ${step}: ${v.length ? "\n  " + v.join("\n  ") : "aucune violation"}`);
  await page.close();
}
await browser.close();
