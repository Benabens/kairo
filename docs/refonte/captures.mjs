// Captures des écrans de Kairo pour la refonte « Kravio » (17/10), thème clair ou sombre.
//
//   cd app && npx next dev -p 3141            # sans .env.local : données de démonstration
//   node docs/refonte/captures.mjs --base http://127.0.0.1:3141 --theme dark --out docs/refonte/captures/sombre
//   node docs/refonte/captures.mjs --theme light --out docs/refonte/captures/clair --only aujourdhui,inbox
//   (--snap <dossier> : copie HTML autonome de chaque écran, comme pour le labo du 17/10)
//
// Chaque écran : un PNG à 1440 × 820 et à 390 × 844, et un rapport (débordement horizontal,
// erreurs de console). `--theme` pose le thème avant le chargement (clé localStorage
// « kairo-theme », lue par le script de thème du layout).
// Chrome : puppeteer-core de la landing v6 (aucune dépendance ajoutée au dépôt).
import { createRequire } from "node:module";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";

const require = createRequire("/Users/abensurbenjamin/Projects/kairo-landing-v6/mockups/landing/v6/package.json");
const puppeteer = require("puppeteer-core");
const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

const arg = (k, d) => { const i = process.argv.indexOf(k); return i === -1 ? d : process.argv[i + 1]; };
const BASE = arg("--base", "http://127.0.0.1:3141");
const THEME = arg("--theme", "dark");
const OUT = resolve(arg("--out", `docs/refonte/captures/${THEME}`));
const SNAP = arg("--snap", null) ? resolve(arg("--snap")) : null;
const ONLY = arg("--only", null)?.split(",") ?? null;
mkdirSync(OUT, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SCREENS = [
  { id: "aujourdhui", path: "/", wait: ".dash" },
  { id: "inbox", path: "/inbox", wait: ".feed-row" },
  { id: "pipeline", path: "/pipeline", wait: ".board .card" },
  { id: "fiche", path: "/inbox", wait: ".feed-row", act: async (p) => { await p.click(".feed-row"); await p.waitForSelector(".modal-wrap.open .modal"); } },
  { id: "reseau", path: "/reseau", wait: ".r-row, .reseau, main" },
  { id: "contact", path: "/reseau", wait: ".r-row", act: async (p) => { await p.click(".r-row"); await p.waitForSelector(".modal-wrap.open .modal"); } },
  { id: "capture", path: "/capture", wait: "main" },
  { id: "reglages", path: "/reglages", wait: ".set-sect" },
  { id: "cmdk", path: "/inbox", wait: ".feed-row", act: async (p) => { await p.evaluate(() => window.dispatchEvent(new Event("kairo:open-cmdk"))); await p.waitForSelector(".cmdk"); await p.keyboard.type("stage"); } },
  { id: "aide", path: "/aide/extension", wait: "main" },
  { id: "login", path: "/login", wait: "main" },
  { id: "legal", path: "/legal/cgu", wait: "main" },
  { id: "404", path: "/cette-page-n-existe-pas", wait: ".status-wrap" },
  { id: "capture-rapide", path: "/capture/rapide", wait: "main" },
];
const VIEWPORTS = [
  { tag: "1440", width: 1440, height: 820 },
  { tag: "390", width: 390, height: 844, isMobile: true, hasTouch: true },
];

const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ["--no-sandbox", "--disable-gpu", "--hide-scrollbars", "--force-device-scale-factor=1"] });
const report = {};
try {
  for (const s of SCREENS) {
    if (ONLY && !ONLY.includes(s.id)) continue;
    const page = await browser.newPage();
    const errors = [];
    page.on("console", (m) => { if (m.type() === "error") errors.push(m.text().slice(0, 300)); });
    page.on("pageerror", (e) => errors.push(String(e).slice(0, 300)));
    await page.evaluateOnNewDocument((t) => { try { localStorage.setItem("kairo-theme", t); } catch {} }, THEME);
    let html = null;
    for (const vp of VIEWPORTS) {
      await page.setViewport({ width: vp.width, height: vp.height, deviceScaleFactor: 1, isMobile: !!vp.isMobile, hasTouch: !!vp.hasTouch });
      await page.goto(`${BASE}${s.path}`, { waitUntil: "networkidle0", timeout: 90_000 });
      await page.waitForSelector(s.wait, { timeout: 60_000 });
      // L'indicateur de développement de Next (bas gauche) n'est pas l'app : retiré des captures.
      await page.addStyleTag({ content: "nextjs-portal{display:none!important}" });
      await sleep(900);
      if (s.act) { await s.act(page); await sleep(500); }
      await page.screenshot({ path: join(OUT, `${s.id}-${vp.tag}.png`) });
      const overflow = await page.evaluate(() => {
        const W = innerWidth;
        const bad = [];
        for (const el of document.querySelectorAll("body *")) {
          const r = el.getBoundingClientRect();
          if (r.width === 0 || r.right <= W + 1) continue;
          // Contenu rogné par un ancêtre qui masque son débordement : invisible, pas un défaut.
          let clipped = false;
          for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
            const ox = getComputedStyle(a).overflowX;
            if (ox !== "visible" && a.getBoundingClientRect().right <= W + 1) { clipped = true; break; }
          }
          if (!clipped) bad.push(`${el.tagName.toLowerCase()}.${[...el.classList].slice(0, 2).join(".")}`);
        }
        // Le juge final : la largeur défilable du conteneur de page (un texte caché positionné en absolu échappe au
        // rognage de son titre et n'apparaît pas dans la boucle ci-dessus — vu en prod le 17/10).
        const sc = document.querySelector(".scroll, .board-scroll");
        if (sc && sc.scrollWidth > sc.clientWidth + 1) bad.unshift(`conteneur défilable +${sc.scrollWidth - sc.clientWidth}px`);
        return bad.slice(0, 6);
      });
      report[`${s.id}-${vp.tag}`] = { overflowX: overflow };
      if (SNAP && vp.tag === "1440") html = await serialize(page);
    }
    if (SNAP && html) { mkdirSync(SNAP, { recursive: true }); writeFileSync(join(SNAP, `${THEME}-${s.id}.html`), html); }
    report[s.id] = { consoleErrors: errors };
    await page.close();
  }
} finally {
  await browser.close();
}
writeFileSync(join(OUT, "rapport.json"), JSON.stringify(report, null, 2));
const problems = Object.entries(report).filter(([, v]) => (v.overflowX && v.overflowX.length) || (v.consoleErrors && v.consoleErrors.length));
console.log(problems.length ? JSON.stringify(Object.fromEntries(problems), null, 1) : "aucun débordement, aucune erreur de console");

/** Copie autonome : DOM figé + feuilles de style inlinées + polices copiées dans ../media. */
async function serialize(page) {
  const MEDIA = join(SNAP, "..", "media");
  mkdirSync(MEDIA, { recursive: true });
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
  const inline = [...css.matchAll(/url\((['"]?)\.\.\/media\/([^'")]+)\1\)/g)].map((m) => m[2]);
  for (const f of new Set(inline)) {
    const out = join(MEDIA, f);
    if (existsSync(out)) continue;
    const res = await fetch(new URL(`/_next/static/media/${f}`, BASE));
    if (res.ok) writeFileSync(out, Buffer.from(await res.arrayBuffer()));
  }
  const html = await page.evaluate(() => {
    const doc = document.documentElement.cloneNode(true);
    doc.querySelectorAll("script, link[rel=stylesheet], link[rel=preload], link[rel=modulepreload], noscript, next-route-announcer, nextjs-portal").forEach((n) => n.remove());
    doc.querySelectorAll("link[rel*=icon], link[rel=manifest]").forEach((n) => n.remove());
    doc.querySelectorAll(".list-in").forEach((n) => n.classList.remove("list-in"));
    return "<!doctype html>\n" + doc.outerHTML;
  });
  return html.replace("</head>", `<style id="snap-css">${css}\n.page-transition{animation:none!important}</style></head>`);
}
