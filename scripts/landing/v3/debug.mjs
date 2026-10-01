// Rendus de diagnostic : chaque lumière seule. node debug.mjs → shots/_debug-<name>.png
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { writeFile, unlink } from "node:fs/promises";
const require = createRequire(import.meta.url);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../../..");
const V3 = path.join(ROOT, "mockups/landing/v3");
const puppeteer = require(path.join(ROOT, "scripts/render-object/node_modules/puppeteer-core"));
const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const variants = JSON.parse(process.argv[2] || '{"key":{"key":1,"sun":0,"hemi":0,"back":0,"fill":0},"sun":{"key":0,"sun":1,"hemi":0,"back":0,"fill":0},"amb":{"key":0,"sun":0,"hemi":1,"back":1,"fill":1},"all":{}}');
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ["--hide-scrollbars", "--enable-gpu-rasterization", "--ignore-gpu-blocklist", "--use-angle=metal"] });
try {
  for (const [name, debug] of Object.entries(variants)) {
    const tmp = path.join(V3, `.debug-${name}.html`);
    await writeFile(tmp, `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;background:#07080c}#s{width:520px;height:760px}#s canvas{display:block;width:100%;height:100%}</style></head><body><div id="s"></div><script src="assets/stele3d.js"></script><script>window.__ready=false;window.KairoStele.mount(document.getElementById('s'),{still:true,maxPixelRatio:1,debug:${JSON.stringify(debug)},onReady:()=>{window.__ready=true}});</script></body></html>`);
    const page = await browser.newPage();
    await page.setViewport({ width: 520, height: 760, deviceScaleFactor: 1 });
    page.on("pageerror", (e) => console.error("pageerror:", String(e)));
    page.on("console", (m) => { if (m.type() === "error") console.error("console:", m.text()); });
    await page.goto(pathToFileURL(tmp).href, { waitUntil: "load" });
    await page.waitForFunction("window.__ready === true", { timeout: 30000 });
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    await page.screenshot({ path: path.join(V3, `shots/_debug-${name}.png`) });
    await page.close(); await unlink(tmp).catch(() => {});
  }
} finally { await browser.close(); }
console.log("ok");
