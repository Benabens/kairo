// Captures de contrôle des e-mails rendus (labo) : clair 680 px, sombre forcé, iPhone 390 px.
import { chromium } from "playwright";
const OUT = process.argv[2];
const base = new URL("../../mockups/emails/out/", import.meta.url);
const names = process.argv.slice(3);
const b = await chromium.launch();
for (const n of names) {
  for (const [suffix, w, file] of [["", 680, `${n}.html`], ["-dark", 680, `${n}.dark.html`], ["-390", 390, `${n}.dark.html`]]) {
    const p = await b.newPage({ viewport: { width: w, height: 900 }, deviceScaleFactor: 1 });
    await p.goto(new URL(file, base).href);
    await p.waitForTimeout(400);
    const overflow = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    await p.screenshot({ path: `${OUT}/${n}${suffix}.png`, fullPage: true });
    console.log(n + suffix, "débordement", overflow);
    await p.close();
  }
}
await b.close();
