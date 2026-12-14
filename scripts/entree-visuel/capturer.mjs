// Captures de l'écran « Aujourd'hui » (compte de démonstration, 1440 × 960 à 4x) pour dalle.py.
// node capturer.mjs <adresse de l'app en DEV_SKIP_AUTH> <dossier>
// PLAYWRIGHT = un dossier node_modules/playwright-core (aucun paquet du dépôt n'en dépend), CHROME = le navigateur.
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT);
const [base, dir] = process.argv.slice(2);
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const p = await (await b.newContext({ viewport: { width: 1440, height: 960 }, deviceScaleFactor: 4, locale: "fr-FR" })).newPage();
await p.goto(base);
await p.waitForTimeout(2500);
// Les marques d'historique chargent la ligne sans rien apporter à cette taille.
await p.addStyleTag({ content: ".tb-best .hist-mark{display:none!important}" });
await p.locator(".tb-best").screenshot({ path: `${dir}/ui-card.png` });
await p.addStyleTag({ content: ".tb-best{visibility:hidden}" });
await p.screenshot({ path: `${dir}/ui-base.png` });
await b.close();
