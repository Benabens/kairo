// Captures et copies figées des écrans de Kairo pour la refonte « Kravio » (17/10).
//
//   cd app && npx next dev -p 3141            # sans .env.local : données de démonstration
//   node docs/refonte/captures.mjs --base http://127.0.0.1:3141 --name actuel --theme none \
//        --out docs/refonte/captures/actuel --snap mockups/labo-refonte/snap
//
// Pour chaque écran (Aujourd'hui, Inbox, Pipeline, fiche d'offre, Réglages) : un PNG à 1440 × 820
// et à 390 × 844, plus une copie HTML autonome (CSS et polices inclus) pour le labo
// (`mockups/labo-refonte/index.html`). `--theme light|dark` pose le thème avant le chargement
// (clé localStorage « kairo-theme », lue par le script de thème du layout) ; `none` = l'app telle quelle.
// Chrome : puppeteer-core de la landing v6 (aucune dépendance ajoutée au dépôt).
import { createRequire } from "node:module";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";

const require = createRequire("/Users/abensurbenjamin/Projects/kairo-landing-v6/mockups/landing/v6/package.json");
const puppeteer = require("puppeteer-core");
const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

const arg = (k, d) => { const i = process.argv.indexOf(k); return i === -1 ? d : process.argv[i + 1]; };
const BASE = arg("--base", "http://127.0.0.1:3141");
const NAME = arg("--name", "actuel");
const THEME = arg("--theme", "none");
const OUT = resolve(arg("--out", `docs/refonte/captures/${NAME}`));
const SNAP = resolve(arg("--snap", "mockups/labo-refonte/snap"));
const ONLY = arg("--only", null);
const MEDIA = join(SNAP, "..", "media");
mkdirSync(OUT, { recursive: true });
mkdirSync(SNAP, { recursive: true });
mkdirSync(MEDIA, { recursive: true });

const SCREENS = [
  { id: "aujourdhui", path: "/", wait: ".today, .dash" },
  { id: "inbox", path: "/inbox", wait: ".feed-row" },
  { id: "pipeline", path: "/pipeline", wait: ".board .card" },
  { id: "fiche", path: "/inbox", wait: ".feed-row", open: true },
  { id: "reglages", path: "/reglages", wait: ".settings, .set-sect" },
];
const VIEWPORTS = [
  { tag: "1440", width: 1440, height: 820 },
  { tag: "390", width: 390, height: 844, isMobile: true, hasTouch: true },
];

const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ["--no-sandbox", "--disable-gpu", "--hide-scrollbars", "--force-device-scale-factor=1"] });
const report = {};
try {
  for (const s of SCREENS) {
    if (ONLY && ONLY !== s.id) continue;
    const page = await browser.newPage();
    const errors = [];
    page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
    page.on("pageerror", (e) => errors.push(String(e)));
    if (THEME !== "none") await page.evaluateOnNewDocument((t) => { try { localStorage.setItem("kairo-theme", t); } catch {} }, THEME);
    let html = null;
    for (const vp of VIEWPORTS) {
      await page.setViewport({ width: vp.width, height: vp.height, deviceScaleFactor: 1, isMobile: !!vp.isMobile, hasTouch: !!vp.hasTouch });
      await page.goto(`${BASE}${s.path}`, { waitUntil: "networkidle0", timeout: 90_000 });
      await page.waitForSelector(s.wait, { timeout: 60_000 });
      // L'indicateur de développement de Next (bas gauche) n'est pas l'app : retiré des captures.
      await page.addStyleTag({ content: "nextjs-portal{display:none!important}" });
      await new Promise((r) => setTimeout(r, 1200));
      if (s.open) {
        await page.click(".feed-row");
        await page.waitForSelector(".modal-wrap.open .modal", { timeout: 20_000 });
        await new Promise((r) => setTimeout(r, 600));
      }
      await page.screenshot({ path: join(OUT, `${s.id}-${vp.tag}.png`) });
      const overflow = await page.evaluate(() => {
        const sc = document.querySelector(".scroll, .board-scroll");
        return document.documentElement.scrollWidth > innerWidth || (sc ? sc.scrollWidth > sc.clientWidth + 1 : false);
      });
      report[`${s.id}-${vp.tag}`] = { overflowX: overflow };
      if (vp.tag === "1440") html = await serialize(page);
    }
    writeFileSync(join(SNAP, `${NAME}-${s.id}.html`), html);
    report[s.id] = { consoleErrors: errors };
    await page.close();
  }
} finally {
  await browser.close();
}
writeFileSync(join(OUT, "rapport.json"), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));

/** Copie autonome : DOM figé + feuilles de style inlinées + polices copiées dans ../media. */
async function serialize(page) {
  const hrefs = await page.evaluate(() => [...document.querySelectorAll("link[rel=stylesheet]")].map((l) => l.href));
  let css = "";
  for (const href of hrefs) css += `\n/* ${href} */\n` + (await (await fetch(href)).text());
  const urls = new Set();
  css = css.replace(/url\((['"]?)(\/[^'")]+)\1\)/g, (m, q, u) => { urls.add(u); return `url(../media/${basename(u.split("?")[0])})`; });
  for (const u of urls) {
    const out = join(MEDIA, basename(u.split("?")[0]));
    if (existsSync(out)) continue;
    const res = await fetch(new URL(u, BASE));
    if (res.ok) writeFileSync(out, Buffer.from(await res.arrayBuffer()));
  }
  // Polices next/font : déclarées en url("../media/X") (relatif au chunk /_next/static/css/…) → /_next/static/media/X.
  const inline = [...css.matchAll(/url\((['"]?)\.\.\/media\/([^'")]+)\1\)/g)].map((m) => m[2]);
  for (const f of new Set(inline)) {
    const out = join(MEDIA, f);
    if (existsSync(out)) continue;
    const res = await fetch(new URL(`/_next/static/media/${f}`, BASE));
    if (res.ok) writeFileSync(out, Buffer.from(await res.arrayBuffer()));
  }
  const imgs = await page.evaluate(() => [...document.querySelectorAll("img[src^='/']")].map((i) => i.getAttribute("src")));
  for (const u of imgs) {
    const out = join(MEDIA, basename(u.split("?")[0]));
    if (!existsSync(out)) { const res = await fetch(new URL(u, BASE)); if (res.ok) writeFileSync(out, Buffer.from(await res.arrayBuffer())); }
  }
  const html = await page.evaluate(() => {
    const doc = document.documentElement.cloneNode(true);
    doc.querySelectorAll("script, link[rel=stylesheet], link[rel=preload], link[rel=modulepreload], noscript, next-route-announcer").forEach((n) => n.remove());
    doc.querySelectorAll("img[src^='/']").forEach((i) => i.setAttribute("src", "../media/" + i.getAttribute("src").split("/").pop().split("?")[0]));
    doc.querySelectorAll("link[rel*=icon], link[rel=manifest]").forEach((n) => n.remove());
    // Les animations d'entrée ont joué : on fige l'état final.
    doc.querySelectorAll(".list-in").forEach((n) => n.classList.remove("list-in"));
    return "<!doctype html>\n" + doc.outerHTML;
  });
  return html.replace("</head>", `<style id="snap-css">${css}\n.page-transition{animation:none!important}</style></head>`);
}
