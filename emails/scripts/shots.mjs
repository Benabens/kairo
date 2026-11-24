// Captures de contrôle d'e-mails rendus en HTML : 680 px et iPhone 390 px, avec le débordement horizontal
// mesuré (doit valoir 0). Le logo est servi depuis app/public/logo/email/ (il peut ne pas être encore en
// ligne). Usage : node scripts/shots.mjs <dossier HTML> <sortie>
import { readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright";

const [src, out] = process.argv.slice(2).map((p) => resolve(p));
const LOGOS = fileURLToPath(new URL("../../app/public/logo/email/", import.meta.url));
const b = await chromium.launch();
for (const file of readdirSync(src).filter((f) => f.endsWith(".html")).sort()) {
  for (const w of [680, 390]) {
    const p = await b.newPage({ viewport: { width: w, height: 900 }, deviceScaleFactor: w === 390 ? 2 : 1, colorScheme: "dark" });
    await p.route("https://app.kairocareer.app/logo/email/*", (r) =>
      r.fulfill({ path: join(LOGOS, new URL(r.request().url()).pathname.split("/").pop()) }),
    );
    await p.goto(pathToFileURL(join(src, file)).href);
    await p.waitForTimeout(300);
    const overflow = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    const name = `${file.replace(/\.html$/, "")}-${w}.png`;
    await p.screenshot({ path: join(out, name), fullPage: true });
    console.log(name, "débordement", overflow);
    await p.close();
  }
}
await b.close();
