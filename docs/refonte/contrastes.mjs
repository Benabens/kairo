// Contrastes mesurés sur le rendu (thème clair et sombre) : texte / fond composé, WCAG 2.1.
//   node docs/refonte/contrastes.mjs http://127.0.0.1:3141
import { createRequire } from "node:module";
const require = createRequire("/Users/abensurbenjamin/Projects/kairo-landing-v6/mockups/landing/v6/package.json");
const puppeteer = require("puppeteer-core");
const BASE = process.argv[2] ?? "http://127.0.0.1:3141";
const b = await puppeteer.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--no-sandbox"] });
// [libellé, sélecteur, seuil] — seuil 3 pour un contour de contrôle (WCAG 1.4.11), sinon 4,5 ou 3 selon la taille.
const PAIRS = [
  ["titre de section (sidebar)", ".side-title"], ["lien de la sidebar", ".side-link:not(.active) .side-label"], ["lien actif", ".side-link.active .side-label"],
  ["e-mail de la carte du compte", ".side-card .who span"], ["fil d'Ariane", ".crumbs .crumb"], ["espace inactif (menu verre)", ".glass-menu button:not(.active)"],
  ["espace actif (menu verre)", ".glass-menu button.active"], ["date d'Aujourd'hui", ".dash-sub"], ["titre de carte", ".dcard-head h2"], ["compteur de carte", ".dcount"],
  ["indication de carte", ".dcard-hint"], ["lien de carte", ".dcard-head .block-link"], ["titre de ligne", ".tb-best .ag-title"], ["méta de ligne", ".tb-best .ag-meta"],
  ["jours restants", ".tb-best .ag-when b"], ["date sous les jours", ".tb-best .ag-when .sub"], ["score (pill)", ".tb-best .score"],
  ["segment actif", ".seg button.on"], ["segment inactif", ".seg button:not(.on)"], ["issue « oui »", ".outcome.o-yes"], ["issue « en cours »", ".outcome.o-pending"],
  ["date relative", ".ag-when time"], ["tâche", ".todo-text"], ["détail de tâche", ".todo-detail"], ["échéance de tâche (rouge)", ".todo-due.danger"],
  ["échéance de tâche (ambre)", ".todo-due.warn"], ["placeholder de la saisie", ".todo-add .field-in"], ["texte vide", ".dempty, .todo-empty"],
  ["jour de l'agenda", ".wk-head"], ["élément d'agenda (titre)", ".wk-text b"], ["élément d'agenda (détail)", ".wk-text span"], ["aujourd'hui (pastille)", ".wk-day.today .wk-head b"],
  ["contour de la case (non coché)", ".todo-box", 3, "border"], ["contour du champ", ".todo-add .field-in", 3, "border"],
];
for (const theme of ["light", "dark"]) {
  const p = await b.newPage();
  await p.evaluateOnNewDocument((t) => { try { localStorage.setItem("kairo-theme", t); } catch {} }, theme);
  await p.setViewport({ width: 1440, height: 900 });
  await p.goto(`${BASE}/`, { waitUntil: "networkidle0" });
  await p.waitForSelector(".dash");
  await new Promise((r) => setTimeout(r, 1200));
  const rows = await p.evaluate((PAIRS) => {
    // Les couleurs calculées sont en oklch() / color() : on les fait convertir par un canvas (sRGB + alpha).
    const cv = document.createElement("canvas"); cv.width = cv.height = 1; const ctx = cv.getContext("2d", { willReadFrequently: true });
    const parse = (s) => { if (!s) return null; ctx.fillStyle = "#010203"; ctx.fillStyle = s; if (ctx.fillStyle === "#010203" && !/#010203/i.test(s)) return null; ctx.clearRect(0, 0, 1, 1); ctx.fillRect(0, 0, 1, 1); const d = ctx.getImageData(0, 0, 1, 1).data; if (d[3] === 0) return null; return [d[0], d[1], d[2], d[3] / 255]; };
    const lum = ([r, g, bb]) => { const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(bb); };
    const ratio = (a, c) => { const la = lum(a), lb = lum(c); return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05); };
    // Fond composé : on remonte les parents jusqu'à un fond opaque, en composant les alphas.
    const bgOf = (el) => { let acc = null; for (let n = el; n; n = n.parentElement) { const c = parse(getComputedStyle(n).backgroundColor); if (!c || c[3] === 0) continue; if (!acc) acc = c; else { const a = acc[3]; acc = [0, 1, 2].map((i) => Math.round(acc[i] * a + c[i] * (1 - a))).concat([Math.min(1, a + c[3] * (1 - a))]); } if (acc[3] >= 0.999) return acc; } return acc ? [0, 1, 2].map((i) => Math.round(acc[i] * acc[3] + 255 * (1 - acc[3]))) : [255, 255, 255]; };
    const out = [];
    for (const [label, sel, minNeed, mode] of PAIRS) {
      const el = document.querySelector(sel);
      if (!el) { out.push({ label, sel, ratio: null }); continue; }
      const cs = getComputedStyle(el);
      let fg = parse(mode === "border" ? cs.borderTopColor : sel.includes("field-in") ? getComputedStyle(el, "::placeholder").color : el.tagName === "text" ? cs.fill : cs.color);
      let bg = mode === "border" ? bgOf(el.parentElement) : bgOf(el.tagName === "text" ? el.parentElement.querySelector("rect") ?? el : el);
      if (el.tagName === "text") { const rect = el.parentElement.querySelector("rect"); if (rect) bg = parse(getComputedStyle(rect).fill) ?? bg; else bg = bgOf(el.closest(".dcard")); }
      if (!fg || !bg) { out.push({ label, sel, ratio: null }); continue; }
      if (fg[3] < 1) fg = [0, 1, 2].map((i) => Math.round(fg[i] * fg[3] + bg[i] * (1 - fg[3])));
      const size = parseFloat(cs.fontSize); const bold = parseInt(cs.fontWeight) >= 700;
      out.push({ label, ratio: Number(ratio(fg, bg).toFixed(2)), px: Number(size.toFixed(1)), need: minNeed ?? (size >= 18 || (bold && size >= 14) ? 3 : 4.5) });
    }
    return out;
  }, PAIRS);
  console.log(`\n== ${theme} ==`);
  for (const r of rows) console.log(`${r.ratio === null ? "  ?  " : (r.ratio >= r.need ? " OK " : "FAIL")}  ${String(r.ratio ?? "—").padStart(5)}  ${r.px ?? ""}px  ${r.label}`);
  await p.close();
}
await b.close();
