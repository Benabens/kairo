// Gates navigateur des maquettes v2, mesurées sur le rendu réel (Chrome headless GPU) :
// 0 erreur console, 0 requête en échec, pas de défilement horizontal, cibles ≥ 44 px au tactile, focus visible,
// contraste ≥ 4.5:1 (≥ 3:1 en grand texte) échantillonné sur la capture, texte informatif ≥ 11 px, images dimensionnées + alt,
// prefers-reduced-motion = aucune animation en cours, poids des ressources (poster ≤ 250 Ko).
// Usage : node scripts/landing/v2/check.mjs [01-stele.html …]  → mockups/landing/v2/shots/check-report.json
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readdir, writeFile, stat, readFile } from "node:fs/promises";
import { fileURLToPath as toPath } from "node:url";
import { launch, openPage } from "./shoot.mjs";

const require = createRequire(import.meta.url);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../../..");
const V2 = path.join(ROOT, "mockups/landing/v2");
const { PNG } = require(path.join(ROOT, "scripts/render-object/node_modules/pngjs"));

const lum = ([r, g, b]) => { const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
const ratio = (a, b) => { const la = lum(a), lb = lum(b); return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05); };

async function auditPage(browser, file, vp) {
  const collect = { console: [], failed: [] };
  const page = await openPage(browser, file, vp, { collect });
  const png = PNG.sync.read(Buffer.from(await page.screenshot({ fullPage: true })));
  const px = (x, y) => { const i = (Math.min(png.height - 1, Math.max(0, y)) * png.width + Math.min(png.width - 1, Math.max(0, x))) * 4; return [png.data[i], png.data[i + 1], png.data[i + 2]]; };
  const data = await page.evaluate((mobile) => {
    const out = { overflow: document.documentElement.scrollWidth > innerWidth + 1, texts: [], targets: [], focus: [], images: [], small: [] };
    const visible = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && cs.display !== "none" && cs.opacity !== "0"; };
    const parseColor = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(",").map(Number); return { rgb: p.slice(0, 3), a: p.length > 3 ? p[3] : 1 }; };
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const seen = new Set();
    let node;
    while ((node = walker.nextNode())) {
      const t = node.textContent.trim();
      if (!t || t.length < 2) continue;
      const el = node.parentElement;
      if (!el || seen.has(el) || !visible(el) || el.closest(".sr-only,script,style,[aria-hidden='true'],.skip")) continue;
      if (typeof el.checkVisibility === "function" && !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      seen.add(el);
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      const range = document.createRange(); range.selectNodeContents(node);
      const rr = range.getBoundingClientRect();
      const size = parseFloat(cs.fontSize);
      const bold = parseInt(cs.fontWeight, 10) >= 700;
      const col = parseColor(cs.color);
      if (!col) continue;
      out.texts.push({ tag: el.tagName.toLowerCase(), cls: el.className && String(el.className).slice(0, 40), text: t.slice(0, 40), size, large: size >= 24 || (size >= 18.66 && bold), color: col.rgb, box: [Math.round(rr.left + scrollX), Math.round(rr.top + scrollY), Math.round(rr.width), Math.round(rr.height)] });
      if (size < 11) out.small.push({ text: t.slice(0, 40), size });
    }
    for (const el of document.querySelectorAll("a,button,input,[role='button']")) {
      if (!visible(el)) continue;
      const r = el.getBoundingClientRect();
      const inline = el.tagName === "A" && el.closest("p,li,.footer-note,.sources-note");
      if (el.classList.contains("skip")) continue;
      out.targets.push({ text: (el.getAttribute("aria-label") || el.textContent || el.placeholder || "").trim().slice(0, 30), w: Math.round(r.width), h: Math.round(r.height), inline: !!inline });
    }
    for (const el of document.querySelectorAll("a[href],button,input,[tabindex]:not([tabindex='-1'])")) {
      if (!visible(el)) continue;
      el.focus({ preventScroll: true });
      const cs = getComputedStyle(el);
      const ok = (cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) >= 1.5) || cs.boxShadow !== "none";
      out.focus.push({ text: (el.getAttribute("aria-label") || el.textContent || el.placeholder || "").trim().slice(0, 30), ok });
      el.blur();
    }
    for (const im of document.querySelectorAll("img")) out.images.push({ src: im.getAttribute("src"), w: im.getAttribute("width"), h: im.getAttribute("height"), alt: im.getAttribute("alt") });
    out.animations = document.getAnimations().length;
    return out;
  }, !!vp.mobile);
  // Contraste sur le rendu : à l'intérieur de la boîte du texte, les pixels sous la médiane de luminance (texte clair)
  // ou au-dessus (texte sombre) sont le fond ; on retient le pire d'entre eux (90e centile côté texte) pour couvrir
  // les dégradés et les images sans être pollué par les glyphes voisins.
  const contrast = [];
  for (const t of data.texts) {
    const [x, y, w, h] = t.box;
    if (w < 2 || h < 2 || y < 0 || y + h > png.height) continue;
    const pts = [];
    const sx = Math.max(1, Math.floor(w / 60)), sy = Math.max(1, Math.floor(h / 24));
    for (let yy = y; yy < y + h; yy += sy) for (let xx = x; xx < x + w; xx += sx) pts.push(px(xx, yy));
    if (pts.length < 12) continue;
    const lums = pts.map(lum).sort((a, b) => a - b);
    const median = lums[Math.floor(lums.length / 2)];
    const textLum = lum(t.color);
    const bgCandidates = pts.filter((p) => (textLum > median ? lum(p) <= median : lum(p) >= median));
    if (!bgCandidates.length) continue;
    bgCandidates.sort((a, b) => (textLum > median ? lum(a) - lum(b) : lum(b) - lum(a)));
    const worst = bgCandidates[Math.min(bgCandidates.length - 1, Math.floor(bgCandidates.length * 0.9))];
    const r = ratio(t.color, worst);
    const need = t.large ? 3 : 4.5;
    if (r < need) contrast.push({ ...t, ratio: +r.toFixed(2), need, bg: worst });
  }
  // Poids : Chrome ne journalise pas les ressources file:// dans Resource Timing ; on lit les fichiers référencés par la page
  // (src, href, srcset, url()) sur le disque — c'est ce qu'un navigateur télécharge réellement, au 1× près.
  const html = await readFile(path.join(V2, file), "utf8");
  const refs = new Set([...html.matchAll(/assets\/[\w.\-\/]+/g)].map((m) => m[0]));
  const perf = [];
  for (const rel of refs) {
    try { const st = await stat(path.join(V2, rel)); perf.push({ name: rel.split("/").pop(), bytes: st.size }); } catch { perf.push({ name: rel, bytes: 0 }); }
  }
  await page.close();
  // reduced motion
  const p2 = await openPage(browser, file, vp, { reducedMotion: true });
  const reduced = await p2.evaluate(() => ({ animations: document.getAnimations().filter((a) => a.playState === "running").length, steleStatic: !document.querySelector(".stele") || document.querySelector(".stele").classList.contains("is-static"), pinned: !!document.querySelector(".pin-spacer") }));
  await p2.close();
  const tooSmall = vp.mobile ? data.targets.filter((t) => !t.inline && (t.w < 44 || t.h < 44)) : data.targets.filter((t) => !t.inline && (t.w < 24 || t.h < 24));
  const noFocus = data.focus.filter((f) => !f.ok);
  const badImages = data.images.filter((i) => !i.w || !i.h || i.alt == null);
  const errors = collect.console.filter((c) => c.type === "error" || c.type === "pageerror");
  const lcp = perf.filter((e) => /stele-poster-1x\.avif|bg-v\d-1x\.avif|stele-cut-1x\.avif/.test(e.name)).reduce((m, e) => Math.max(m, e.bytes), 0);
  const firstView = perf.filter((e) => /fonts\.css|-1x\.avif$/.test(e.name)).reduce((s2, e) => s2 + e.bytes, 0);
  return {
    lcpCandidateBytes: lcp, firstViewBytes: firstView,
    consoleErrors: errors, consoleWarnings: collect.console.filter((c) => c.type === "warning"), failedRequests: collect.failed,
    overflow: data.overflow, textsMeasured: data.texts.length, contrastFails: contrast, smallText: data.small, targetsTooSmall: tooSmall, focusMissing: noFocus, badImages,
    reduced, resources: perf.sort((a, b) => b.bytes - a.bytes).slice(0, 12), totalBytes: perf.reduce((s, e) => s + e.bytes, 0),
  };
}

const files = process.argv.slice(2).filter((a) => a.endsWith(".html"));
const pages = files.length ? files : (await readdir(V2)).filter((f) => /^\d\d-.*\.html$/.test(f)).sort();
const browser = await launch();
const report = {};
try {
  for (const file of pages) {
    report[file] = {};
    for (const vp of [{ name: "1440", width: 1440, height: 900 }, { name: "390", width: 390, height: 844, mobile: true }]) {
      const r = await auditPage(browser, file, vp);
      report[file][vp.name] = r;
      const flag = (n) => (n ? `✗ ${n}` : "✓ 0");
      console.log(`${file} @${vp.name}: console ${flag(r.consoleErrors.length)} · réseau ${flag(r.failedRequests.length)} · overflow ${r.overflow ? "✗" : "✓"} · contraste ${flag(r.contrastFails.length)}/${r.textsMeasured} · <11px ${flag(r.smallText.length)} · cibles<44 ${flag(r.targetsTooSmall.length)} · focus manquant ${flag(r.focusMissing.length)} · images ${flag(r.badImages.length)} · reduced: anim ${r.reduced.animations} statique ${r.reduced.steleStatic ? "✓" : "✗"} · poids total ${(r.totalBytes / 1024).toFixed(0)} Ko, 1er écran ${(r.firstViewBytes / 1024).toFixed(0)} Ko, LCP ${(r.lcpCandidateBytes / 1024).toFixed(0)} Ko`);
      for (const c of r.contrastFails.slice(0, 8)) console.log(`   contraste ${c.ratio}:1 (${c.need}) — <${c.tag}.${c.cls}> « ${c.text} » ${JSON.stringify(c.color)} sur ${JSON.stringify(c.bg)}`);
      for (const t of r.targetsTooSmall.slice(0, 6)) console.log(`   cible ${t.w}×${t.h} — « ${t.text} »`);
      for (const c of r.consoleErrors.slice(0, 4)) console.log(`   console: ${c.text.slice(0, 160)}`);
      for (const f of r.failedRequests.slice(0, 4)) console.log(`   échec: ${f}`);
    }
  }
} finally {
  await browser.close();
}
await writeFile(path.join(V2, "shots/check-report.json"), JSON.stringify(report, null, 2));
