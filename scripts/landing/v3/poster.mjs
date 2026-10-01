// Rend le poster de la stèle v3 (même scene.js, still: true) en PNG alpha 2× + un aperçu composé sur le fond de la page
// (halo et nappe CSS comme dans index.html) pour juger la pierre. Chrome local headless GPU (mêmes flags que render-object).
// Usage : node poster.mjs [--preview-only]   → mockups/landing/v3/assets/stele-poster.png, shots/_preview-stele.png, shots/_zoom-stele.png
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { writeFile, unlink } from "node:fs/promises";
const require = createRequire(import.meta.url);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../../..");
const V3 = path.join(ROOT, "mockups/landing/v3");
const puppeteer = require(path.join(ROOT, "scripts/render-object/node_modules/puppeteer-core"));
const CHROME = process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const W = 520, H = 760;
const page_html = (bg) => `<!doctype html><html><head><meta charset="utf-8"><style>
html,body{margin:0;background:${bg ? "#07080c" : "transparent"}}
#wrap{position:relative;width:${W}px;height:${H}px;overflow:hidden}
.halo{position:absolute;left:20px;top:0;width:480px;height:520px;background:radial-gradient(circle at 42% 38%,rgba(214,193,154,.17) 0%,rgba(214,193,154,.06) 38%,rgba(7,8,12,0) 68%)}
.floor{position:absolute;left:-40px;top:660px;width:600px;height:120px;background:radial-gradient(ellipse at 50% 40%,rgba(214,193,154,.13) 0%,rgba(214,193,154,.04) 40%,rgba(7,8,12,0) 70%)}
#s{position:absolute;inset:0}#s canvas{display:block;width:100%;height:100%}
</style></head><body><div id="wrap">${bg ? '<div class="halo"></div><div class="floor"></div>' : ""}<div id="s"></div></div>
<script src="assets/stele3d.js"></script><script>
window.__ready=false;const r=window.KairoStele.mount(document.getElementById('s'),{still:true,maxPixelRatio:2,onReady:()=>{window.__ready=true}});
if(!r){window.__failed=true}
</script></body></html>`;

const previewOnly = process.argv.includes("--preview-only");
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ["--hide-scrollbars", "--enable-gpu-rasterization", "--ignore-gpu-blocklist", "--use-angle=metal"] });
try {
  const shoot = async (bg, out, opts = {}) => {
    const tmp = path.join(V3, `.poster-${bg ? "bg" : "alpha"}.html`);
    await writeFile(tmp, page_html(bg));
    const page = await browser.newPage();
    await page.setViewport({ width: W, height: H, deviceScaleFactor: opts.dpr || 2 });
    page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") console.error("console:", m.text()); });
    page.on("pageerror", (e) => console.error("pageerror:", String(e)));
    await page.goto(pathToFileURL(tmp).href, { waitUntil: "load" });
    await page.waitForFunction("window.__ready === true || window.__failed === true", { timeout: 30000 });
    if (await page.evaluate(() => window.__failed === true)) throw new Error("WebGL indisponible en headless");
    await new Promise((r) => setTimeout(r, 250));
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    await page.screenshot({ path: out, omitBackground: !bg, clip: opts.clip || { x: 0, y: 0, width: W, height: H } });
    const gpu = await page.evaluate(() => { const gl = document.querySelector("canvas").getContext("webgl2"); const d = gl && gl.getExtension("WEBGL_debug_renderer_info"); return d ? gl.getParameter(d.UNMASKED_RENDERER_WEBGL) : "?"; });
    await page.close();
    await unlink(tmp).catch(() => {});
    console.log("→", path.relative(ROOT, out), "GPU:", gpu);
  };
  await shoot(true, path.join(V3, "shots/_preview-stele.png"), { dpr: 1 });
  await shoot(true, path.join(V3, "shots/_zoom-stele.png"), { dpr: 2, clip: { x: 130, y: 40, width: 260, height: 380 } });
  if (!previewOnly) await shoot(false, path.join(V3, "assets/stele-poster.png"), { dpr: 2 });
} finally {
  await browser.close();
}
