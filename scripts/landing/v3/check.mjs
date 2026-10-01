// Gates v3 mesurées sur le rendu réel (Chrome headless GPU) : 0 erreur console, 0 requête en échec, pas de défilement horizontal (390),
// contraste ≥ 4.5:1 (≥ 3:1 en grand) échantillonné sur la capture, texte ≥ 11 px, cibles ≥ 44 px (zone de clic réelle, ::before compris),
// focus visible, images dimensionnées + alt, reduced-motion = 0 animation et poster seul, poster ≤ 200 Ko, i/s de la scène.
// Usage : node check.mjs → mockups/landing/v3/shots/check-report.json
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { writeFile, stat, readFile } from "node:fs/promises";
import { launch, openPage, V3, sleep } from "./shoot.mjs";
const require = createRequire(import.meta.url);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../../..");
const { PNG } = require(path.join(ROOT, "scripts/render-object/node_modules/pngjs"));
const lum = ([r, g, b]) => { const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
const ratio = (a, b) => { const la = lum(a), lb = lum(b); return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05); };

async function audit(browser, vp) {
  const collect = { console: [], failed: [] };
  const page = await openPage(browser, vp, { collect });
  // i/s de la scène sur 2 s (compteur de frames du moteur)
  const fps = await page.evaluate(async () => {
    const s = document.getElementById("stele");
    if (!s.classList.contains("is-live")) return null;
    const t0 = performance.now();
    let n = 0;
    await new Promise((res) => { const tick = () => { n++; if (performance.now() - t0 < 2000) requestAnimationFrame(tick); else res(); }; requestAnimationFrame(tick); });
    return Math.round(n / ((performance.now() - t0) / 1000));
  });
  await page.evaluate(() => { window.ScrollTrigger && (window.scrollTo(0, document.documentElement.scrollHeight), window.ScrollTrigger.update()); });
  await sleep(1500);
  await page.evaluate(() => window.scrollTo(0, 0));
  await sleep(400);
  const png = PNG.sync.read(Buffer.from(await page.screenshot({ fullPage: true })));
  const px = (x, y) => { const i = (Math.min(png.height - 1, Math.max(0, y)) * png.width + Math.min(png.width - 1, Math.max(0, x))) * 4; return [png.data[i], png.data[i + 1], png.data[i + 2]]; };
  const data = await page.evaluate(() => {
    const out = { overflow: document.documentElement.scrollWidth > innerWidth + 1, scrollWidth: document.documentElement.scrollWidth, texts: [], targets: [], focus: [], images: [], small: [] };
    const visible = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && cs.display !== "none" && cs.opacity !== "0"; };
    const parseColor = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[\s,\/]+/).map(Number); return { rgb: p.slice(0, 3) }; };
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const seen = new Set(); let node;
    while ((node = walker.nextNode())) {
      const t = node.textContent.trim();
      if (!t || t.length < 2) continue;
      const el = node.parentElement;
      if (!el || seen.has(el) || !visible(el) || el.closest(".sr-only,script,style,[aria-hidden='true'],.skip")) continue;
      if (typeof el.checkVisibility === "function" && !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      seen.add(el);
      const cs = getComputedStyle(el);
      const range = document.createRange(); range.selectNodeContents(node);
      const rr = range.getBoundingClientRect();
      const size = parseFloat(cs.fontSize);
      const bold = parseInt(cs.fontWeight, 10) >= 700;
      const col = parseColor(cs.color); if (!col) continue;
      out.texts.push({ tag: el.tagName.toLowerCase(), cls: String(el.className || "").slice(0, 40), text: t.slice(0, 40), size, large: size >= 24 || (size >= 18.66 && bold), color: col.rgb, box: [Math.round(rr.left + scrollX), Math.round(rr.top + scrollY), Math.round(rr.width), Math.round(rr.height)] });
      if (size < 11) out.small.push({ text: t.slice(0, 40), size });
    }
    for (const el of document.querySelectorAll("a,button,input,[role='button']")) {
      if (!visible(el) || el.classList.contains("skip")) continue;
      const r = el.getBoundingClientRect();
      let top = r.top, bottom = r.bottom, left = r.left, right = r.right;
      const b = getComputedStyle(el, "::before");
      if (b.content !== "none" && b.position === "absolute") { const t = parseFloat(b.top) || 0, bo = parseFloat(b.bottom) || 0; top = Math.min(top, r.top + t); bottom = Math.max(bottom, r.bottom - bo); }
      const inline = el.tagName === "A" && !!el.closest("p,li");
      out.targets.push({ text: (el.getAttribute("aria-label") || el.textContent || el.placeholder || "").trim().slice(0, 30), w: Math.round(right - left), h: Math.round(bottom - top), inline });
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
    out.h1 = document.querySelectorAll("h1").length;
    out.headings = [...document.querySelectorAll("h1,h2,h3")].map((h) => h.tagName + ":" + h.textContent.trim().slice(0, 30));
    return out;
  });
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
    const bg = pts.filter((p) => (textLum > median ? lum(p) <= median : lum(p) >= median));
    if (!bg.length) continue;
    bg.sort((a, b) => (textLum > median ? lum(a) - lum(b) : lum(b) - lum(a)));
    const worst = bg[Math.min(bg.length - 1, Math.floor(bg.length * 0.9))];
    const r = ratio(t.color, worst);
    const need = t.large ? 3 : 4.5;
    if (r < need) contrast.push({ ...t, ratio: +r.toFixed(2), need, bg: worst });
  }
  await page.close();
  const p2 = await openPage(browser, vp, { reducedMotion: true });
  const reduced = await p2.evaluate(() => ({ animations: document.getAnimations().filter((a) => a.playState === "running").length, posterOnly: document.getElementById("stele").classList.contains("is-fallback") && !document.querySelector(".stele-canvas") }));
  await p2.close();
  const tooSmall = data.targets.filter((t) => !t.inline && (t.w < 44 || t.h < 44));
  const errors = collect.console.filter((c) => c.type === "error" || c.type === "pageerror");
  const html = await readFile(path.join(V3, "index.html"), "utf8");
  const refs = new Set([...html.matchAll(/assets\/[\w.\-\/]+/g)].map((m) => m[0]));
  const resources = [];
  for (const rel of refs) { try { const st = await stat(path.join(V3, rel)); resources.push({ name: rel.split("/").pop(), bytes: st.size }); } catch { resources.push({ name: rel, bytes: 0, missing: true }); } }
  const poster = resources.filter((r) => /stele-poster-/.test(r.name));
  return {
    fps, consoleErrors: errors, consoleWarnings: collect.console.filter((c) => c.type === "warning"), failedRequests: collect.failed,
    overflow: data.overflow, scrollWidth: data.scrollWidth, textsMeasured: data.texts.length, contrastFails: contrast, smallText: data.small, targetsTooSmall: tooSmall,
    focusMissing: data.focus.filter((f) => !f.ok), badImages: data.images.filter((i) => !i.w || !i.h || i.alt == null), h1: data.h1, headings: data.headings,
    reduced, poster, posterOk: poster.length === 4 && poster.every((p) => p.bytes > 0 && p.bytes <= 200 * 1024), resources: resources.sort((a, b) => b.bytes - a.bytes), totalBytes: resources.reduce((s, e) => s + e.bytes, 0),
  };
}
const browser = await launch();
const report = {};
try {
  for (const vp of [{ name: "1440", width: 1440, height: 900 }, { name: "390", width: 390, height: 844, mobile: true }]) {
    const r = await audit(browser, vp);
    report[vp.name] = r;
    const flag = (n) => (n ? `✗ ${n}` : "✓ 0");
    console.log(`@${vp.name}: console ${flag(r.consoleErrors.length)} · réseau ${flag(r.failedRequests.length)} · overflow ${r.overflow ? "✗ " + r.scrollWidth : "✓"} · contraste ${flag(r.contrastFails.length)}/${r.textsMeasured} · <11px ${flag(r.smallText.length)} · cibles<44 ${flag(r.targetsTooSmall.length)} · focus manquant ${flag(r.focusMissing.length)} · images ${flag(r.badImages.length)} · h1 ${r.h1} · reduced: anim ${r.reduced.animations}, poster seul ${r.reduced.posterOnly ? "✓" : "✗"} · poster ${r.posterOk ? "✓" : "✗"} ${r.poster.map((p) => `${p.name} ${(p.bytes / 1024).toFixed(0)} Ko`).join(", ")} · ${r.fps == null ? "scène non live" : r.fps + " i/s"} · poids ${(r.totalBytes / 1024).toFixed(0)} Ko`);
    for (const c of r.contrastFails.slice(0, 10)) console.log(`   contraste ${c.ratio}:1 (${c.need}) — <${c.tag}.${c.cls}> « ${c.text} » ${JSON.stringify(c.color)} sur ${JSON.stringify(c.bg)}`);
    for (const t of r.targetsTooSmall.slice(0, 8)) console.log(`   cible ${t.w}×${t.h} — « ${t.text} »`);
    for (const c of r.consoleErrors.slice(0, 5)) console.log(`   console: ${c.text.slice(0, 200)}`);
    for (const c of r.consoleWarnings.slice(0, 5)) console.log(`   warning: ${c.text.slice(0, 200)}`);
    for (const f of r.failedRequests.slice(0, 5)) console.log(`   échec: ${f}`);
    for (const f of r.focusMissing.slice(0, 5)) console.log(`   focus: « ${f.text} »`);
  }
} finally { await browser.close(); }
await writeFile(path.join(V3, "shots/check-report.json"), JSON.stringify(report, null, 2));
