// Contrastes mesurés sur le rendu, proposition « AIApply » (25/10) : TOUT texte visible de chaque écran,
// deux thèmes, contre son fond composé (WCAG 2.1 : 4,5:1, ou 3:1 pour un grand texte ≥ 24 px ou ≥ 18,7 px gras).
//   cd app && npx next dev -p 3141          # sans .env.local : données de démonstration
//   node docs/refonte-aiapply/contrastes.mjs http://127.0.0.1:3141 > docs/refonte-aiapply/contrastes.txt
// Chrome : puppeteer-core d'un autre projet du Mac (aucune dépendance ajoutée au dépôt).
import { createRequire } from "node:module";
const require = createRequire("/Users/abensurbenjamin/Projects/portfolio/package.json");
const puppeteer = require("puppeteer-core");
const BASE = process.argv[2] ?? "http://127.0.0.1:3141";
const SCREENS = [
  ["aujourdhui", "/", ".dash"],
  ["inbox", "/inbox", ".jobs-row"],
  ["fiche", "/inbox", ".jobs-row", async (p) => { await p.click(".jobs-row .olink-stretch"); await p.waitForSelector(".modal-wrap.open .fit-aside"); }],
  ["courrier", "/courrier", ".mail-item"],
  ["courrier-lu", "/courrier", ".mail-item", async (p) => { await p.click(".mail-list li:nth-child(2) .mail-item"); await p.waitForSelector(".mail-pane.has-mail"); }],
  ["pipeline", "/pipeline", ".board .card"],
  ["reglages", "/reglages", ".set-sect"],
];
const b = await puppeteer.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--no-sandbox"] });
let fails = 0;
for (const theme of ["light", "dark"]) {
  for (const [id, path, wait, act] of SCREENS) {
    const p = await b.newPage();
    await p.evaluateOnNewDocument((t) => { try { localStorage.setItem("kairo-theme", t); } catch {} }, theme);
    await p.setViewport({ width: 1440, height: 900 });
    await p.goto(`${BASE}${path}`, { waitUntil: "networkidle0" });
    await p.waitForSelector(wait);
    await new Promise((r) => setTimeout(r, 900));
    if (act) { await act(p); await new Promise((r) => setTimeout(r, 600)); }
    const res = await p.evaluate(() => {
      const cv = document.createElement("canvas"); cv.width = cv.height = 1; const ctx = cv.getContext("2d", { willReadFrequently: true });
      const parse = (s) => { if (!s || s === "transparent") return null; ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = "#000"; ctx.fillStyle = s; ctx.fillRect(0, 0, 1, 1); const d = ctx.getImageData(0, 0, 1, 1).data; if (d[3] === 0) return null; return [d[0], d[1], d[2], d[3] / 255]; };
      const lum = ([r, g, bb]) => { const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(bb); };
      const ratio = (a, c) => { const la = lum(a), lb = lum(c); return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05); };
      const bgOf = (el) => { const layers = []; for (let n = el; n; n = n.parentElement) { const c = parse(getComputedStyle(n).backgroundColor); if (c) { layers.push(c); if (c[3] >= 0.999) break; } } let acc = [255, 255, 255]; for (const c of layers.reverse()) acc = [0, 1, 2].map((i) => Math.round(c[i] * c[3] + acc[i] * (1 - c[3]))); return acc; };
      const seen = new Set(); const out = [];
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let t = walker.nextNode(); t; t = walker.nextNode()) {
        if (!t.nodeValue.trim()) continue;
        const el = t.parentElement; if (!el || seen.has(el)) continue; seen.add(el);
        const cs = getComputedStyle(el); const r = el.getBoundingClientRect();
        if (r.width < 1 || r.height < 1 || cs.visibility === "hidden" || Number(cs.opacity) === 0) continue;
        if (el.closest("[aria-hidden=true] .tile, .tile, .sr-only, script, style, [inert]")) continue;
        if (el.closest(".scrim, .modal-wrap:not(.open)")) continue;
        if (document.querySelector(".modal-wrap.open") && !el.closest(".modal-wrap.open")) continue;   // fiche ouverte : seul son texte compte
        if (el.closest("button[disabled], [aria-disabled=true]")) continue;   // contrôles désactivés : exemptés
        if (el.closest(".sep, .slash, .fit-bar, .glass-menu .dot")) continue;
        if (el.closest(".r-avatar")) continue;   // initiales décoratives (aria-hidden) sur dégradé : exemptées, comme les tuiles   // séparateurs « · » et « / » : décoratifs, exemptés (DESIGN.md)
        let o = 1; for (let n = el; n; n = n.parentElement) o *= Number(getComputedStyle(n).opacity);
        if (o === 0) continue;   // bulle du rail au repos : invisible, mesurée quand elle s'affiche (texte encre sur encre inversée)
        const fg = parse(cs.color); if (!fg) continue;
        const bg = bgOf(el);
        const a = fg[3] * o; const comp = [0, 1, 2].map((i) => Math.round(fg[i] * a + bg[i] * (1 - a)));
        const size = parseFloat(cs.fontSize); const bold = Number(cs.fontWeight) >= 700;
        const need = size >= 24 || (size >= 18.66 && bold) ? 3 : 4.5;
        const rr = ratio(comp, bg);
        out.push({ txt: t.nodeValue.trim().slice(0, 40), cls: (el.className && el.className.baseVal === undefined ? String(el.className) : "").split(" ").slice(0, 2).join("."), tag: el.tagName.toLowerCase(), r: Math.round(rr * 100) / 100, need, size });
      }
      return out;
    });
    const bad = res.filter((x) => x.r < x.need);
    const min = res.reduce((m, x) => (x.r < m.r ? x : m), { r: 99 });
    fails += bad.length;
    console.log(`${theme.padEnd(5)} ${id.padEnd(12)} ${String(res.length).padStart(4)} textes · plus faible ${min.r}:1 (${min.tag}.${min.cls} « ${min.txt} ») · sous le seuil : ${bad.length}`);
    for (const x of bad.slice(0, 12)) console.log(`      ${x.r}:1 < ${x.need} · ${x.tag}.${x.cls} · ${x.size}px · « ${x.txt} »`);
    await p.close();
  }
}
console.log(fails ? `\n${fails} texte(s) sous le seuil` : "\nAucun texte sous le seuil");
await b.close();
