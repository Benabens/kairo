/**
 * Même écran avant / après (chantier perf-2610, 26/10/2026) : deux serveurs de dev en bypass local
 * (`DEV_SKIP_AUTH`, vraie session du propriétaire, sous la RLS), l'un sur la référence (main),
 * l'autre sur la branche, mêmes données. Pour chaque écran et chaque largeur : le texte visible
 * de l'écran (zone principale + sidebar) doit être identique, et une capture de chaque côté est
 * gardée pour l'œil. Lecture seule : aucun clic qui écrive.
 *
 *   cd scripts/perf && npm i --no-save playwright
 *   ../../app/node_modules/.bin/tsx same-screens.mts http://127.0.0.1:3112 http://127.0.0.1:3111 <dossier des captures>
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium, type Page } from "playwright";

const [BEFORE, AFTER, OUT = "./same-screens"] = process.argv.slice(2);
if (!BEFORE || !AFTER) throw new Error("usage : same-screens.mts <avant> <après> [dossier]");
mkdirSync(OUT, { recursive: true });

const ROUTES = ["/", "/inbox", "/pipeline", "/entreprises", "/echeances", "/reseau", "/courrier", "/reglages", "/cv"];
const WIDTHS = [1440, 390];

/** Le texte de l'écran, sans ce qui bouge seul (heure, « il y a N min »). */
async function screenText(page: Page): Promise<string> {
  const text = await page.evaluate(`(() => {
    const root = document.querySelector(".app") || document.body;
    return root.innerText;
  })()`);
  return String(text)
    .replace(/il y a \d+ (min|h|j|s)/g, "il y a N")
    .replace(/\b\d{1,2}:\d{2}\b/g, "HH:MM")
    .replace(/[ \t]+/g, " ")
    .trim();
}

async function settle(page: Page, url: string): Promise<{ ms: number; status: number }> {
  const t0 = Date.now();
  const res = await page.goto(url, { waitUntil: "networkidle", timeout: 120_000 });
  // L'hydratation et les lectures après montage (tranche d'Aujourd'hui, vue de l'Inbox, file…).
  await page.waitForTimeout(1500);
  await page.waitForLoadState("networkidle", { timeout: 60_000 }).catch(() => undefined);
  return { ms: Date.now() - t0, status: res?.status() ?? 0 };
}

const browser = await chromium.launch({ channel: "chrome" });
let failures = 0;
const report: string[] = [];
for (const width of WIDTHS) {
  const context = await browser.newContext({ viewport: { width, height: width > 500 ? 900 : 844 }, colorScheme: "dark" });
  const page = await context.newPage();
  // Erreurs de page, par côté : seules celles de la branche font échouer la comparaison.
  let side: "avant" | "après" = "avant";
  const errors: Record<"avant" | "après", string[]> = { avant: [], après: [] };
  page.on("pageerror", (e) => errors[side].push(`${page.url()} : ${e.message.slice(0, 120)}`));
  for (const route of ROUTES) {
    side = "avant";
    const before = await settle(page, BEFORE + route);
    const textBefore = await screenText(page);
    await page.screenshot({ path: `${OUT}/${width}${route.replace(/\//g, "_") || "_"}-avant.png`, fullPage: false });
    side = "après";
    const after = await settle(page, AFTER + route);
    const textAfter = await screenText(page);
    await page.screenshot({ path: `${OUT}/${width}${route.replace(/\//g, "_") || "_"}-apres.png`, fullPage: false });
    const same = textBefore === textAfter;
    if (!same) {
      failures++;
      writeFileSync(`${OUT}/${width}${route.replace(/\//g, "_") || "_"}-diff.txt`, `--- avant\n${textBefore}\n\n--- après\n${textAfter}\n`);
    }
    const line = `${width} px ${route.padEnd(13)} ${same ? "identique" : "DIFFÉRENT"}  (${textAfter.length} car.)  avant ${before.status} ${before.ms} ms · après ${after.status} ${after.ms} ms`;
    report.push(line);
    console.log(line);
  }
  for (const k of ["avant", "après"] as const) {
    if (!errors[k].length) continue;
    if (k === "après") failures++;
    const line = `${width} px : erreurs de page (${k}) : ${errors[k].slice(0, 5).join(" | ")}`;
    report.push(line);
    console.log(line);
  }
  await context.close();
}
await browser.close();
writeFileSync(`${OUT}/rapport.txt`, report.join("\n") + "\n");
process.exit(failures ? 1 : 0);
