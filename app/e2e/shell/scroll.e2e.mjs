// E2E « chaque écran du shell défile » (retour de Ben du 29/11 : Mes compétences ne bougeait ni à la
// molette ni au trackpad). Le shell bloque le document (`html:has(.app) { overflow: hidden }`) :
// une page qui oublie son `.scroll` est figée. Pour chaque écran : molette au centre de la zone
// principale ; ÉCHEC si le contenu dépasse la fenêtre et que rien n'a défilé. Bureau puis téléphone.
//
// Contre un `next dev` en mode démonstration (sans .env.local, donc sans Supabase) :
//   cd app && NODE_ENV=development npx next dev --turbopack -p 3125
//   PLAYWRIGHT=<chemin>/node_modules/playwright/index.mjs KAIRO_E2E_BASE=http://127.0.0.1:3125 node e2e/shell/scroll.e2e.mjs [écran,écran…]
// Le premier passage compile chaque route : un faux échec isolé se relance avant de conclure.
const { chromium } = await import(process.env.PLAYWRIGHT ?? "playwright");
const BASE = process.env.KAIRO_E2E_BASE ?? "http://127.0.0.1:3125";
const ROUTES = (
  process.argv[2] ??
  "/,/inbox,/pipeline,/reglages,/leviers,/leviers/veille,/leviers/vues-en-vrai,/capture,/echeances,/entretiens,/cv,/cv/jury,/entreprises,/entrainement,/entrainement/questions,/entrainement/preparation,/courrier,/labos,/competences,/competences/rag,/reseau,/reseau/chemins"
).split(",");

const browser = await chromium.launch({ channel: "chrome" });
let failed = 0;
for (const [w, h] of [
  [1280, 720],
  [390, 844],
]) {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  for (const route of ROUTES) {
    await page.goto(BASE + route, { waitUntil: "networkidle", timeout: 60_000 });
    await page.waitForTimeout(600);
    const probe = () =>
      page.evaluate(() => {
        const all = [...(document.querySelector(".main") ?? document.body).querySelectorAll("*")];
        return {
          bottom: Math.max(...all.map((e) => e.getBoundingClientRect().bottom)),
          scrolled: all.reduce((s, e) => s + e.scrollTop, 0) + (document.scrollingElement?.scrollTop ?? 0),
        };
      });
    const before = await probe();
    const at = await page.evaluate(() => {
      const b = (document.querySelector(".page-transition") ?? document.querySelector(".main") ?? document.body).getBoundingClientRect();
      return { x: b.left + b.width * 0.6, y: b.top + Math.min(b.height, innerHeight) * 0.6 };
    });
    await page.mouse.move(at.x, at.y);
    await page.mouse.wheel(0, 800);
    await page.waitForTimeout(400);
    const after = await probe();
    const stuck = before.bottom > h + 4 && after.scrolled <= before.scrolled;
    if (stuck) failed++;
    console.log(`${stuck ? "ÉCHEC" : "ok   "} ${w}×${h} ${route}`);
  }
  await page.close();
}
await browser.close();
process.exit(failed ? 1 : 0);
