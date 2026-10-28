// A/B local : main (3412) contre la pile QA (3411), même base de prod, même session, en alternance.
import { chromium } from "playwright";
import { readFileSync } from "node:fs";
import { sessionCookies, revoke } from "./session.mjs";
const AXE = readFileSync("node_modules/axe-core/axe.min.js", "utf8");
const BASES = { main: "http://127.0.0.1:3412", qa: "http://127.0.0.1:3411" };
const mode = process.argv[2] ?? "paint";
const s = await sessionCookies(undefined, "127.0.0.1");
const browser = await chromium.launch({ headless: true, channel: "chrome" });
async function ctxFor(w = 1440, touch = false) {
  const ctx = await browser.newContext({ viewport: { width: w, height: w < 500 ? 844 : 900 }, isMobile: touch, hasTouch: touch, deviceScaleFactor: touch ? 2 : 1, locale: "fr-FR" });
  await ctx.addCookies(s.cookies.map((c) => ({ ...c, secure: false })));
  await ctx.route(/supabase\.co\/rest\/v1\//, (r) => (r.request().method() !== "GET" && !/\/rpc\/(inbox_view|inbox_counts|shell_bundle|reseau_bundle|kairo_has_access)/.test(r.request().url()) ? r.abort() : r.continue()));
  await ctx.route(/\/auth\/signout|\/api\/scan|_vercel\/insights/, (r) => r.abort());
  return ctx;
}
async function paint(name, base, path, net) {
  const ctx = await ctxFor();
  const p = await ctx.newPage();
  if (net) { const c = await ctx.newCDPSession(p); await c.send("Network.enable"); await c.send("Network.emulateNetworkConditions", { offline: false, latency: 562.5, downloadThroughput: (1.6 * 1024 * 1024) / 8 * 0.9, uploadThroughput: (750 * 1024) / 8 * 0.9 }); }
  const t = Date.now();
  await p.goto(base + path, { waitUntil: "commit", timeout: 120000 });
  await p.locator('aside a[href="/inbox"]').first().waitFor({ timeout: 120000 });
  const real = Date.now() - t;
  const m = await p.evaluate(() => { const n = performance.getEntriesByType("navigation")[0]; return { ttfb: Math.round(n.responseStart), end: Math.round(n.responseEnd), fcp: Math.round(performance.getEntriesByName("first-contentful-paint")[0]?.startTime ?? -1) }; });
  await ctx.close();
  return `${name.padEnd(4)} ${path.padEnd(8)} ${net ? "3G " : "   "} 1er affichage ${String(m.fcp).padStart(5)} ms · contenu réel ${String(real).padStart(5)} ms · ttfb ${m.ttfb} · fin doc ${m.end}`;
}
if (mode === "paint") {
  for (let i = 0; i < 3; i++) for (const [n, b] of Object.entries(BASES)) for (const path of ["/", "/inbox"]) console.log(await paint(n, b, path, false));
  for (const [n, b] of Object.entries(BASES)) console.log(await paint(n, b, "/", true));
}
if (mode === "paint2") {
  const res = { main: [], qa: [] };
  for (let i = 0; i < 6; i++) {
    const order = i % 2 ? ["qa", "main"] : ["main", "qa"];
    for (const n of order) {
      const line = await paint(n, BASES[n], "/", false);
      const fcp = Number(line.match(/1er affichage +(-?\d+)/)[1]); const real = Number(line.match(/contenu réel +(\d+)/)[1]);
      res[n].push({ fcp: fcp < 0 ? real : fcp, real });
      console.log(line);
    }
  }
  const med = (a) => { const b = [...a].sort((x, y) => x - y); return b[Math.floor(b.length / 2)]; };
  for (const n of ["main", "qa"]) console.log(`MÉDIANE ${n} : 1er affichage ${med(res[n].map((r) => r.fcp))} ms · contenu réel ${med(res[n].map((r) => r.real))} ms`);
}
if (mode === "reglages") {
  for (let i = 0; i < 2; i++) for (const [n, b] of Object.entries(BASES)) {
    const ctx = await ctxFor(); const p = await ctx.newPage();
    const starts = new Map(); let last = 0; let count = 0; const t = Date.now();
    p.on("request", (r) => r.method() === "POST" && r.headers()["next-action"] && (starts.set(r, Date.now()), count++));
    p.on("response", (res) => starts.has(res.request()) && (last = Date.now() - t));
    await p.goto(b + "/reglages", { waitUntil: "domcontentloaded", timeout: 120000 });
    await p.locator("h1").first().waitFor();
    const h1 = Date.now() - t;
    // toutes les sections remplies : plus aucun « Lecture… » / « Chargement » dans la page
    await p.waitForFunction(() => !/Lecture…|Chargement…|Lecture en cours/.test(document.querySelector("main")?.innerText ?? ""), null, { timeout: 60000 }).catch(() => {});
    const filled = Date.now() - t;
    const sections = await p.evaluate(() => ({ sources: /Entreprises suivies|Sources/.test(document.body.innerText), gmail: /Gmail/.test(document.body.innerText), abo: /Abonnement/.test(document.body.innerText) }));
    console.log(`${n.padEnd(4)} Réglages : h1 ${h1} ms · sections remplies ${filled} ms · ${count} actions serveur, dernière réponse ${last} ms · ${JSON.stringify(sections)}`);
    await ctx.close();
  }
}
if (mode === "a11y") {
  for (const [n, b] of Object.entries(BASES)) {
    const ctx = await ctxFor(); const p = await ctx.newPage();
    for (const path of ["/pipeline", "/entreprises", "/entretiens", "/entrainement", "/entrainement/preparation"]) {
      await p.goto(b + path, { waitUntil: "domcontentloaded", timeout: 120000 });
      await p.locator("h1").first().waitFor({ timeout: 60000 }).catch(() => {});
      await p.waitForTimeout(800);
      await p.addScriptTag({ content: AXE });
      const v = await p.evaluate(async () => (await axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21aa", "best-practice"] } })).violations.map((x) => `${x.id}×${x.nodes.length}`));
      const tabs = path === "/pipeline" ? await p.evaluate(() => [...document.querySelectorAll("[role=tab]")].length + " onglets, tablist aria-owns=" + (document.querySelector("[role=tablist]")?.getAttribute("aria-owns")?.split(" ").length ?? 0)) : "";
      console.log(`${n.padEnd(4)} ${path.padEnd(26)} axe ${v.join(",") || "0"} ${tabs}`);
    }
    await ctx.close();
  }
}
if (mode === "tip") {
  for (const [n, b] of Object.entries(BASES)) {
    const ctx = await ctxFor(390, true); const p = await ctx.newPage();
    await p.goto(b + "/inbox", { waitUntil: "domcontentloaded", timeout: 120000 });
    await p.locator('aside a[href="/entreprises"]').first().waitFor({ timeout: 60000 });
    await p.locator('aside a[href="/entreprises"]').first().tap();
    await p.waitForURL(/entreprises/); await p.waitForTimeout(800);
    const op = await p.evaluate(() => getComputedStyle(document.querySelector('aside a[href="/entreprises"] .side-label')).opacity);
    await p.keyboard.press("Tab");
    const kb = await p.evaluate(() => { const l = document.activeElement?.querySelector?.(".side-label"); return l ? getComputedStyle(l).opacity : "pas de bulle sur l'élément focalisé"; });
    await p.screenshot({ path: `out/tip-${n}.png` });
    console.log(`${n.padEnd(4)} après un tap sur « Entreprises » : opacité de la bulle ${op} · au clavier (Tab) : ${kb}`);
    await ctx.close();
  }
}
await browser.close();
console.log("session", await revoke(s.accessToken));
