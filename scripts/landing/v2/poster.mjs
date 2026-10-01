// Rend le poster de repli de la stèle 3D (même pose que la première image de la boucle) en PNG alpha,
// avec le Chrome local en headless GPU (mêmes flags que scripts/render-object/render.mjs).
// → mockups/landing/v2/assets/stele-poster.png (2×, 1040×1120) ; calibrate.py --poster en fait l'AVIF/WebP 1×/2×.
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { writeFile, unlink } from "node:fs/promises";
const require = createRequire(import.meta.url);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../../..");
const puppeteer = require(path.join(ROOT, "scripts/render-object/node_modules/puppeteer-core"));
const CHROME = process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const W = Number(process.env.POSTER_W || 560), H = Number(process.env.POSTER_H || 720);
const html = `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;background:transparent}#s{width:${W}px;height:${H}px}#s canvas{display:block;width:100%;height:100%}</style></head>
<body><div id="s"></div><script src="assets/stele3d.js"></script><script>
window.__ready=false;const r=window.KairoStele.mount(document.getElementById('s'),{still:true,pose:'initial',maxPixelRatio:2,onReady:()=>{window.__ready=true}});
if(!r){window.__failed=true}
</script></body></html>`;
const tmp = path.join(ROOT, "mockups/landing/v2/.poster.html");
await writeFile(tmp, html);
const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: ["--hide-scrollbars", "--enable-gpu-rasterization", "--ignore-gpu-blocklist", "--use-angle=metal", "--enable-unsafe-webgpu"],
});
try {
  const page = await browser.newPage();
  await page.setViewport({ width: W, height: H, deviceScaleFactor: 2 });
  page.on("console", (m) => { if (m.type() === "error") console.error("console:", m.text()); });
  await page.goto(pathToFileURL(tmp).href, { waitUntil: "load" });
  await page.waitForFunction("window.__ready === true || window.__failed === true", { timeout: 30000 });
  const failed = await page.evaluate(() => window.__failed === true);
  if (failed) throw new Error("WebGL indisponible en headless : poster non rendu");
  await new Promise((r) => setTimeout(r, 300));
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const out = path.join(ROOT, "mockups/landing/v2/assets/stele-poster.png");
  await page.screenshot({ path: out, omitBackground: true, clip: { x: 0, y: 0, width: W, height: H } });
  const info = await page.evaluate(() => { const gl = document.querySelector("canvas").getContext("webgl2"); const d = gl && gl.getExtension("WEBGL_debug_renderer_info"); return d ? gl.getParameter(d.UNMASKED_RENDERER_WEBGL) : "?"; });
  console.log("poster rendu →", path.relative(ROOT, out), "GPU:", info);
} finally {
  await browser.close();
  await unlink(tmp).catch(() => {});
}
