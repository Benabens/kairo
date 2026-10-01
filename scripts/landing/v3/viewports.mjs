// Contrôle multi-viewports : débordement horizontal + captures 320 / 768 / 1024 / 1280 / 1536.
import path from "node:path";
import { launch, openPage, V3 } from "./shoot.mjs";
const browser = await launch();
try {
  for (const [w, h, mobile] of [[320, 690, true], [768, 1024, true], [1024, 768, false], [1280, 800, false], [1536, 960, false]]) {
    const page = await openPage(browser, { name: String(w), width: w, height: h, mobile });
    const r = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: innerWidth, h1: document.querySelector(".h1").getBoundingClientRect().right, hud: (() => { const e = document.querySelector(".hud"); const b = e.getBoundingClientRect(); return getComputedStyle(e).display === "none" ? "masqué" : Math.round(b.right); })() }));
    console.log(`${w}×${h}: scrollWidth ${r.sw} / ${r.iw} ${r.sw > r.iw + 1 ? "✗ DÉBORDEMENT" : "✓"} · h1 droite ${Math.round(r.h1)} · HUD droite ${r.hud}`);
    await page.screenshot({ path: path.join(V3, `shots/_vp-${w}.png`), captureBeyondViewport: false });
    await page.close();
  }
} finally { await browser.close(); }
