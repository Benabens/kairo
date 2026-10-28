// Les actions serveur lancées à l'ouverture d'une fiche et au chargement de Réglages : en série ou en parallèle ?
import { chromium } from "playwright";
import { sessionCookies, revoke } from "./session.mjs";
const BASE = "https://app.kairocareer.app";
const s = await sessionCookies();
const browser = await chromium.launch({ headless: true, channel: "chrome" });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "fr-FR" });
await ctx.addCookies(s.cookies);
await ctx.route(/supabase\.co\/rest\/v1\//, (r) => (r.request().method() !== "GET" && !/\/rpc\/(inbox_view|inbox_counts|shell_bundle|reseau_bundle|kairo_has_access)/.test(r.request().url()) ? r.abort() : r.continue()));
const p = await ctx.newPage();
let t0 = 0; const rows = [];
const starts = new Map();
p.on("request", (r) => { if (r.method() === "POST" && r.headers()["next-action"]) starts.set(r, Date.now()); });
p.on("response", (res) => { const r = res.request(); if (starts.has(r)) rows.push({ id: r.headers()["next-action"].slice(0, 8), start: starts.get(r) - t0, end: Date.now() - t0 }); });
async function probe(label, fn) {
  rows.length = 0; t0 = Date.now();
  await fn();
  await p.waitForLoadState("networkidle", { timeout: 30000 }).catch(() => {});
  await p.waitForTimeout(500);
  console.log(`${label} : ${rows.length} actions, fin ${Math.max(0, ...rows.map((r) => r.end))} ms`);
  for (const r of rows.sort((a, b) => a.start - b.start)) console.log(`   ${r.id} ${String(r.start).padStart(5)} → ${String(r.end).padStart(5)} (${r.end - r.start} ms)`);
}
for (let i = 0; i < 2; i++) await probe(`Réglages (rechargement ${i + 1})`, async () => { await p.goto(BASE + "/reglages", { waitUntil: "domcontentloaded", timeout: 120000 }); await p.locator("h1").first().waitFor(); });
await browser.close();
console.log("session", await revoke(s.accessToken));
