// E2E « Déplier sans bulle qui clignote » (retour de Ben du 29/11). Barre repliée, survol du bouton
// (la bulle s'affiche), clic ; toutes les animations ralenties ×10 (CDP Animation.setPlaybackRate),
// la bulle relevée à chaque image pendant le glissement. ÉCHEC si elle est visible (opacité > 0,05)
// après le clic. Les deux sens : déplier puis replier. Avant la correction : 17 images sur 70 avec la
// bulle, qui sautait d'à droite du bouton à dessous puis suivait son glissement.
//
//   PLAYWRIGHT=<chemin>/node_modules/playwright/index.mjs KAIRO_E2E_BASE=http://127.0.0.1:3125 node e2e/shell/sidebar-tip.e2e.mjs
const { chromium } = await import(process.env.PLAYWRIGHT ?? "playwright");
const BASE = process.env.KAIRO_E2E_BASE ?? "http://127.0.0.1:3125";

const browser = await chromium.launch({ channel: "chrome" });
let failed = 0;
for (const start of ["collapsed", "expanded"]) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, colorScheme: "dark" });
  await ctx.addInitScript((s) => {
    try {
      localStorage.setItem("kairo.sidebar", s);
    } catch {
      /* sans stockage : la barre part dépliée */
    }
  }, start);
  const page = await ctx.newPage();
  await page.goto(`${BASE}/competences`, { waitUntil: "networkidle", timeout: 60_000 });
  await page.waitForTimeout(800);
  const cdp = await ctx.newCDPSession(page);
  await cdp.send("Animation.enable");
  const box = await page.locator(".side-toggle").boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(500);
  await cdp.send("Animation.setPlaybackRate", { playbackRate: 0.1 });
  await page.mouse.down();
  await page.mouse.up();
  const t0 = Date.now();
  let frames = 0;
  let shown = 0;
  while (Date.now() - t0 < 2600) {
    const op = await page.evaluate(() => Number(getComputedStyle(document.querySelector(".side-tip")).opacity));
    frames++;
    if (op > 0.05) shown++;
  }
  if (shown) failed++;
  console.log(`${shown ? "ÉCHEC" : "ok   "} ${start === "collapsed" ? "déplier" : "replier"} : bulle visible sur ${shown} images / ${frames}`);
  await ctx.close();
}
await browser.close();
process.exit(failed ? 1 : 0);
