// Vérification du labo : console, débordement, iframes chargées, ⤢ (mode solo), desktop 1440 et mobile 390.
import { chromium } from "playwright";
const URL0 = "http://127.0.0.1:8907/labo-emails.html";
const OUT = process.argv[2];
const b = await chromium.launch();
for (const [name, w, h] of [["desk", 1440, 900], ["mob", 390, 844]]) {
  const p = await b.newPage({ viewport: { width: w, height: h } });
  const errs = [];
  p.on("console", (m) => m.type() === "error" && errs.push(m.text()));
  p.on("pageerror", (e) => errs.push(String(e)));
  await p.goto(URL0);
  await p.waitForTimeout(2500);
  const info = await p.evaluate(() => ({
    overflow: document.documentElement.scrollWidth - innerWidth,
    frames: [...document.querySelectorAll("iframe")].filter((f) => f.offsetParent).map((f) => f.contentDocument?.body?.innerText.length ?? -1),
  }));
  await p.screenshot({ path: `${OUT}/lab-${name}.png`, fullPage: false });
  console.log(name, JSON.stringify(info), "erreurs:", errs);
  if (name === "desk") {
    await p.click("#mail button[data-m=connexion]");
    await p.waitForTimeout(1800);
    await p.screenshot({ path: `${OUT}/lab-desk-connexion.png` });
    await p.click("#list .c[data-i='1']");
    await p.waitForTimeout(600);
    await p.screenshot({ path: `${OUT}/lab-desk-objet.png` });
    const [tab] = await Promise.all([p.context().waitForEvent("page"), (async () => { await p.click("#list .c[data-i='0']"); await p.waitForTimeout(800); await p.click(".opt:nth-child(3) .zoom"); })()]);
    await tab.waitForLoadState(); await tab.waitForTimeout(1500);
    console.log("solo", tab.url(), await tab.title());
    await tab.screenshot({ path: `${OUT}/lab-solo.png` });
  }
  await p.close();
}
await b.close();
