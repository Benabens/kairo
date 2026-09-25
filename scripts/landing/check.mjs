// Gates de la section 6 du brief, côté navigateur (puppeteer-core + Chrome local).
// Écrit scripts/landing/.build/check/{vp}.png (DPR 1), {vp}-2x.png (DPR 2), rects.json, report.json.
// Les contrôles pixel (stèle entière dans le trou, contraste sur le rendu) sont dans verify.py.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { mkdir, stat, writeFile } from "node:fs/promises";
import { launch, openHero, VIEWPORTS, HERO } from "./shoot.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../..");
const OUT = path.join(HERE, ".build/check");

const SEL = {
  cavity: ".cavity", stele: ".stele-wrap img", wrap: ".stele-wrap", tear: ".tear",
  h1: "h1", sub: ".sub", pill: ".pill", cta1: ".btn-primary", cta2: ".btn-ghost", nav: ".nav-link", brand: ".brand", copy: ".copy",
  next_h2: ".next h2", next_p: ".next p", next: ".next", hero: ".hero",
};

function rectsScript(sel) {
  return `(() => { const out = {}; for (const [k, s] of Object.entries(${JSON.stringify(sel)})) { const el = document.querySelector(s); if (!el) { out[k] = null; continue; } const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); out[k] = { x: r.x, y: r.y, w: r.width, h: r.height, color: cs.color, bg: cs.backgroundColor, font: cs.fontFamily, size: cs.fontSize, weight: cs.fontWeight }; } return out; })()`;
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const browser = await launch();
  const report = { hero: HERO, viewports: {}, weight: {}, console: [], network: { external: [] } };
  try {
    for (const vp of VIEWPORTS) {
      const r = { name: vp.name, width: vp.width, height: vp.height };
      const page = await browser.newPage();
      const requested = new Set();
      // Externe = tout ce qui n'est ni un fichier local ni une data: URI (police et masques inlinés).
      page.on("request", (q) => { const u = q.url(); requested.add(u); if (!u.startsWith("file://") && !u.startsWith("data:")) report.network.external.push(u); });
      page.on("console", (m) => { if (["error", "warning"].includes(m.type())) report.console.push(`[${vp.name}] ${m.type()}: ${m.text()}`); });
      page.on("pageerror", (e) => report.console.push(`[${vp.name}] pageerror: ${e.message}`));
      await page.setViewport({ width: vp.width, height: vp.height, deviceScaleFactor: 1, isMobile: !!vp.mobile, hasTouch: !!vp.mobile });
      await page.goto(HERO, { waitUntil: "load" });
      await page.evaluate(async () => { await document.fonts.ready; await Promise.all([...document.images].map((im) => im.decode().catch(() => {}))); await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res))); });
      r.rects = await page.evaluate(rectsScript(SEL));
      r.dpr = await page.evaluate(() => devicePixelRatio);
      r.scroll = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth, innerWidth, bodyScrollWidth: document.body.scrollWidth }));
      r.fonts = await page.evaluate(() => ({ interLoaded: [...document.fonts].some((f) => f.family.replace(/"/g, "") === "Inter" && f.status === "loaded"), check: document.fonts.check("600 16px Inter"), h1Font: getComputedStyle(document.querySelector("h1")).fontFamily }));
      r.masks = await page.evaluate(() => { const c = getComputedStyle(document.querySelector(".cavity")); const p = getComputedStyle(document.querySelector(".paper")); return { cavityMask: c.maskImage || c.webkitMaskImage, paperMask: p.maskImage || p.webkitMaskImage, paperMaskComposite: p.maskComposite || p.webkitMaskComposite }; });
      // Cibles tactiles ≥ 44 px
      r.targets = await page.evaluate(() => [...document.querySelectorAll("a, button")].map((el) => { const b = el.getBoundingClientRect(); return { text: (el.getAttribute("aria-label") || el.textContent || "").trim().slice(0, 30), w: Math.round(b.width), h: Math.round(b.height), ok: b.width >= 44 && b.height >= 44 }; }));
      // Focus visible sur les CTA : Tab jusqu'au CTA primaire, capture, style d'outline.
      const focusInfo = [];
      for (const key of ["cta1", "cta2"]) {
        await page.evaluate(() => document.activeElement && document.activeElement.blur());
        await page.evaluate(() => window.scrollTo(0, 0));
        let found = false;
        for (let i = 0; i < 12; i++) {
          await page.keyboard.press("Tab");
          const active = await page.evaluate((s) => document.activeElement === document.querySelector(s), SEL[key]);
          if (active) { found = true; break; }
        }
        const info = await page.evaluate((s) => { const el = document.querySelector(s); const cs = getComputedStyle(el); const b = el.getBoundingClientRect(); return { matchesFocusVisible: el.matches(":focus-visible"), outlineStyle: cs.outlineStyle, outlineWidth: cs.outlineWidth, outlineColor: cs.outlineColor, outlineOffset: cs.outlineOffset, rect: { x: b.x, y: b.y, w: b.width, h: b.height } }; }, SEL[key]);
        const pad = 10;
        const clip = { x: Math.max(0, info.rect.x - pad), y: Math.max(0, info.rect.y - pad), width: info.rect.w + 2 * pad, height: info.rect.h + 2 * pad };
        await page.screenshot({ path: path.join(OUT, `${vp.name}-focus-${key}.png`), clip });
        focusInfo.push({ key, found, ...info, clip });
      }
      r.focus = focusInfo;
      await page.evaluate(() => document.activeElement && document.activeElement.blur());
      // Parallaxe : sans reduced-motion, un mouvement de pointeur doit déplacer la stèle (pointeur fin seulement).
      await page.mouse.move(Math.round(vp.width * 0.9), Math.round(vp.height * 0.2));
      await new Promise((res) => setTimeout(res, 600));
      r.parallax = { transformAfterMove: await page.evaluate(() => getComputedStyle(document.querySelector(".stele-wrap")).transform) };
      await page.mouse.move(Math.round(vp.width / 2), Math.round(vp.height / 2));
      await new Promise((res) => setTimeout(res, 700));
      // Capture de référence (pointeur au centre → transform ≈ identité)
      r.parallax.transformAtCenter = await page.evaluate(() => getComputedStyle(document.querySelector(".stele-wrap")).transform);
      await page.evaluate(() => { document.querySelector(".stele-wrap").style.transform = ""; });
      await page.evaluate(() => window.scrollTo(0, 0));
      await new Promise((res) => setTimeout(res, 120));
      // Capture de TOUTE la page (clip explicite : pas de redimensionnement du viewport, donc svh intact).
      const docH = await page.evaluate(() => document.documentElement.scrollHeight);
      await page.screenshot({ path: path.join(OUT, `${vp.name}.png`), clip: { x: 0, y: 0, width: vp.width, height: docH }, captureBeyondViewport: true });
      r.rects_after = await page.evaluate(rectsScript(SEL));
      r.docHeight = docH;
      // Poids : fichiers réellement demandés (DPR 1)
      r.requested = [...requested].filter((u) => u.startsWith("file://")).map((u) => path.relative(ROOT, fileURLToPath(u)));
      let total = 0; const files = {};
      for (const f of r.requested) { const s = await stat(path.join(ROOT, f)); files[f] = s.size; total += s.size; }
      r.weight = { total, files };
      await page.close();

      // DPR 2 : capture pour le zoom 2×, poids DPR 2, reduced-motion.
      const page2 = await openHero(browser, vp, { dpr: 2 });
      const requested2 = new Set();
      await page2.close();
      const page3 = await browser.newPage();
      page3.on("request", (q) => requested2.add(q.url()));
      await page3.setViewport({ width: vp.width, height: vp.height, deviceScaleFactor: 2, isMobile: !!vp.mobile, hasTouch: !!vp.mobile });
      await page3.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
      await page3.goto(HERO, { waitUntil: "load" });
      await page3.evaluate(async () => { await document.fonts.ready; await Promise.all([...document.images].map((im) => im.decode().catch(() => {}))); await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res))); });
      await page3.mouse.move(Math.round(vp.width * 0.9), Math.round(vp.height * 0.2));
      await new Promise((res) => setTimeout(res, 600));
      r.reducedMotion = await page3.evaluate(() => ({ matches: matchMedia("(prefers-reduced-motion: reduce)").matches, transform: getComputedStyle(document.querySelector(".stele-wrap")).transform, btnTransition: getComputedStyle(document.querySelector(".btn-primary")).transitionDuration }));
      await page3.evaluate(() => { document.querySelector(".stele-wrap").style.transform = ""; });
      const docH2 = await page3.evaluate(() => document.documentElement.scrollHeight);
      await page3.screenshot({ path: path.join(OUT, `${vp.name}-2x.png`), clip: { x: 0, y: 0, width: vp.width, height: docH2 }, captureBeyondViewport: true });
      r.requested2x = [...requested2].filter((u) => u.startsWith("file://")).map((u) => path.relative(ROOT, fileURLToPath(u)));
      let total2 = 0; for (const f of r.requested2x) { const s = await stat(path.join(ROOT, f)); total2 += s.size; }
      r.weight2x = { total: total2 };
      await page3.close();
      report.viewports[vp.name] = r;
      console.log(`✓ ${vp.name}: scrollWidth ${r.scroll.scrollWidth}/${r.scroll.innerWidth} · poids DPR1 ${(total / 1024).toFixed(0)} Ko · DPR2 ${(total2 / 1024).toFixed(0)} Ko · Inter ${r.fonts.interLoaded} · parallaxe ${r.parallax.transformAfterMove} · reduced ${r.reducedMotion.transform}`);
    }
  } finally {
    await browser.close();
  }
  await writeFile(path.join(OUT, "report.json"), JSON.stringify(report, null, 2));
  console.log(`console: ${report.console.length} message(s) · requêtes externes: ${report.network.external.length}`);
  for (const m of report.console) console.log("  " + m);
}
main().catch((e) => { console.error(e); process.exit(1); });
