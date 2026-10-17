// Bord des champs de saisie (WCAG 1.4.11, ≥ 3:1) mesuré sur le rendu, deux thèmes, sur les écrans qui ont des champs.
//   node docs/refonte/bords-champs.mjs http://127.0.0.1:3141
// Pour chaque champ visible : contraste du bord contre le fond extérieur (composé) ET contre le remplissage du champ ;
// on garde le plus faible des deux.
import { createRequire } from "node:module";
const require = createRequire("/Users/abensurbenjamin/Projects/kairo-landing-v6/mockups/landing/v6/package.json");
const puppeteer = require("puppeteer-core");
const BASE = process.argv[2] ?? "http://127.0.0.1:3141";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PAGES = [
  { id: "aujourdhui", path: "/" },
  { id: "reseau", path: "/reseau" },
  { id: "contact", path: "/reseau", act: async (p) => { await p.click(".r-row"); await p.waitForSelector(".modal-wrap.open .modal"); } },
  { id: "capture", path: "/capture" },
  { id: "reglages", path: "/reglages" },
  { id: "login", path: "/login" },
  { id: "pipeline-ajout", path: "/pipeline", act: async (p) => { await p.click(".col-add"); await sleep(300); } },
  { id: "fiche-suivie", path: "/pipeline", act: async (p) => { await p.click(".board .card"); await p.waitForSelector(".modal-wrap.open .modal"); } },
  { id: "capture-rapide", path: "/capture/rapide" },
];
const b = await puppeteer.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--no-sandbox"] });
let worst = Infinity, fails = 0;
for (const theme of ["dark", "light"]) {
  console.log(`\n== ${theme} ==`);
  for (const pg of PAGES) {
    const p = await b.newPage();
    await p.setViewport({ width: 1440, height: 900 });
    await p.goto(`${BASE}${pg.path}?theme=${theme}`, { waitUntil: "networkidle0" });
    await sleep(900);
    if (pg.act) { try { await pg.act(p); await sleep(500); } catch (e) { console.log(`  ${pg.id}: action impossible (${e.message.slice(0, 60)})`); } }
    const rows = await p.evaluate(() => {
      const cv = document.createElement("canvas"); cv.width = cv.height = 1; const ctx = cv.getContext("2d", { willReadFrequently: true });
      const rgba = (s) => { ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = "#000"; ctx.fillStyle = s; ctx.fillRect(0, 0, 1, 1); const d = ctx.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
      const lum = ([r, g, bb]) => { const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(bb); };
      const ratio = (a, c) => { const la = lum(a), lb = lum(c); return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05); };
      const bgOf = (el) => { const layers = []; for (let n = el; n; n = n.parentElement) { const c = rgba(getComputedStyle(n).backgroundColor); if (c[3] > 0) { layers.push(c); if (c[3] >= 0.999) break; } } let acc = [255, 255, 255]; for (const c of layers.reverse()) acc = [0, 1, 2].map((i) => Math.round(c[i] * c[3] + acc[i] * (1 - c[3]))); return acc; };
      const sel = "input:not([type=checkbox]):not([type=radio]):not([type=hidden]):not([type=range]):not([type=file]), textarea, select, .df-value.editable, .side-search";
      const out = [];
      for (const el of document.querySelectorAll(sel)) {
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        const cs = getComputedStyle(el);
        if (cs.visibility === "hidden" || parseFloat(cs.borderTopWidth) === 0) continue;
        if (el.closest(".cmdk, .r-rel-select")) continue;
        const outside = bgOf(el.parentElement);
        const fill = bgOf(el);
        const border = rgba(cs.borderTopColor);
        const bc = [0, 1, 2].map((i) => Math.round(border[i] * border[3] + outside[i] * (1 - border[3])));
        const v = Math.min(ratio(bc, outside), ratio(bc, fill));
        out.push({ what: `${el.tagName.toLowerCase()}.${[...el.classList].slice(0, 2).join(".")}`, v: Number(v.toFixed(2)) });
      }
      return out;
    });
    const min = rows.length ? Math.min(...rows.map((r) => r.v)) : null;
    const bad = rows.filter((r) => r.v < 3);
    if (min !== null) worst = Math.min(worst, min);
    fails += bad.length;
    console.log(`  ${pg.id.padEnd(15)} ${String(rows.length).padStart(2)} champs, minimum ${min ?? "—"}${bad.length ? "  ÉCHEC : " + bad.map((r) => `${r.what} ${r.v}`).join(", ") : ""}`);
    await p.close();
  }
}
await b.close();
console.log(`\nminimum général : ${worst.toFixed(2)} — ${fails} champ(s) sous 3:1`);
