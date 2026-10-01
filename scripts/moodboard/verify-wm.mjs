import puppeteer from "puppeteer-core";
const out = "/Users/abensurbenjamin/Projects/kairo/mockups/labo-wordmark/_verif/";
import { mkdirSync } from "fs"; mkdirSync(out, { recursive: true });
const b = await puppeteer.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: "new" });
const errs = [];
// 1. snap with Overused + default comet, and with Chakra Petch
for (const [name, f] of [["actuel", null], ["overused", "'Overused Grotesk'"], ["chakra", "'Chakra Petch'"], ["clash", "'Clash Display'"]]) {
  const p = await b.newPage(); await p.setViewport({ width: 1440, height: 820 });
  p.on("console", m => m.type() === "error" && errs.push(name + ": " + m.text())); p.on("pageerror", e => errs.push(name + ": " + e.message));
  await p.goto("http://127.0.0.1:8817/snap/index.html", { waitUntil: "networkidle0" });
  if (f) await p.evaluate(f => { document.documentElement.classList.add("txt"); const s = document.createElement("style"); s.textContent = ":root{--wf:" + f + "}"; document.head.appendChild(s); return window.kwm(); }, f);
  await new Promise(r => setTimeout(r, 1200));
  await p.screenshot({ path: out + "snap-" + name + ".png" }); await p.close();
}
// 2. lab desktop + mobile
for (const [n, w, h] of [["lab-d", 1440, 900], ["lab-m", 390, 844]]) {
  const p = await b.newPage(); await p.setViewport({ width: w, height: h });
  p.on("pageerror", e => errs.push(n + ": " + e.message));
  await p.goto("http://127.0.0.1:8817/lab/wordmark.html", { waitUntil: "networkidle0" });
  await new Promise(r => setTimeout(r, 4000));
  const info = await p.evaluate(() => ({ opts: document.querySelectorAll(".opt").length, sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth,
    ok: [...document.querySelectorAll(".opt iframe")].filter(f => { try { return f.contentDocument.documentElement.classList.contains("txt"); } catch (e) { return false; } }).length }));
  console.log(n, JSON.stringify(info));
  await p.screenshot({ path: out + n + ".png" }); await p.close();
}
console.log("errors:", errs.length ? errs.join("\n") : "none");
await b.close();
