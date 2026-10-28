// Actions principales sur le compte de Ben, chronométrées. Lecture seule : écritures du navigateur vers
// Supabase coupées ; le déplacement d'une carte du Pipeline coupe l'action serveur (rien n'est écrit).
// node actions.mjs [--w 390]
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
import { sessionCookies, revoke } from "./session.mjs";

const W = process.argv.includes("--w") ? Number(process.argv[process.argv.indexOf("--w") + 1]) : 1440;
const OUT = `out/actions-${W}`;
mkdirSync(OUT, { recursive: true });
const BASE = "https://app.kairocareer.app";
const s = await sessionCookies();
const browser = await chromium.launch({ headless: true, channel: "chrome", args: ["--use-angle=metal", "--enable-gpu"] });
const ctx = await browser.newContext({ viewport: { width: W, height: W < 500 ? 844 : 900 }, isMobile: W < 500, hasTouch: W < 500, deviceScaleFactor: W < 500 ? 3 : 1, locale: "fr-FR" });
await ctx.addCookies(s.cookies);
await ctx.route(/supabase\.co\/rest\/v1\//, (r) => (r.request().method() !== "GET" && !/\/rpc\/(inbox_view|inbox_counts|shell_bundle|reseau_bundle|kairo_has_access|search|company_|catalog_)/.test(r.request().url()) && r.request().method() !== "HEAD" ? (console.log("  ⛔ écriture navigateur coupée", r.request().method(), r.request().url().slice(0, 100)), r.abort()) : r.continue()));
await ctx.route(/\/auth\/signout|\/api\/scan|\/api\/mail\/google\/start/, (r) => r.abort());
const page = await ctx.newPage();
const problems = [];
let step = "";
page.on("console", (m) => (m.type() === "error" || m.type() === "warning") && !/Deprecated API/.test(m.text()) && problems.push(`${step} · console.${m.type()} · ${m.text().slice(0, 220)}`));
page.on("pageerror", (e) => problems.push(`${step} · pageerror · ${String(e).slice(0, 220)}`));
page.on("response", (r) => r.status() >= 400 && problems.push(`${step} · http ${r.status()} · ${r.request().method()} ${r.url().slice(0, 120)}`));
const actions = [];
page.on("request", (r) => r.method() === "POST" && r.url().startsWith(BASE) && actions.push(`${step} · POST ${r.url().replace(BASE, "")} ${r.headers()["next-action"] ? "action " + r.headers()["next-action"].slice(0, 10) : ""}`));
const res = [];
async function timed(name, fn) {
  step = name;
  const t = Date.now();
  let note = "";
  try {
    note = (await fn()) ?? "";
  } catch (e) {
    note = `ÉCHEC ${String(e).split("\n")[0].slice(0, 160)}`;
  }
  const ms = Date.now() - t;
  res.push({ name, ms, note });
  console.log(`${String(ms).padStart(6)} ms  ${name}${note ? " — " + note : ""}`);
  await page.screenshot({ path: `${OUT}/${res.length}-${name.replace(/[^a-z0-9]+/gi, "_").slice(0, 40)}.png` }).catch(() => {});
}

await timed("Inbox (chargement complet)", async () => {
  await page.goto(`${BASE}/inbox`, { waitUntil: "domcontentloaded", timeout: 90_000 });
  await page.locator(".jobs-row, [data-offer-row]").first().waitFor({ timeout: 60_000 });
  return `${await page.locator(".jobs-row").count()} lignes`;
});

const firstTitle = page.locator(".jobs-row a[href]").first();
const offerTitle = (await firstTitle.textContent())?.trim();
await timed("ouvrir une fiche (clic)", async () => {
  await firstTitle.click();
  await page.locator(".modal-wrap.open [role=dialog]").first().waitFor({ timeout: 30_000 });
  const t1 = Date.now();
  await page.locator(".modal-wrap.open [role=dialog] h1, .modal-wrap.open [role=dialog] h2").first().waitFor({ timeout: 30_000 });
  // la description de l'annonce arrive par une action serveur
  await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => {});
  return `URL ${new URL(page.url()).pathname} · contenu complet +${Date.now() - t1} ms · « ${offerTitle?.slice(0, 40)} »`;
});
await timed("fermer la fiche (Échap)", async () => {
  await page.keyboard.press("Escape");
  await page.locator(".modal-wrap.open").first().waitFor({ state: "detached", timeout: 10_000 }).catch(async () => { if (await page.locator(".modal-wrap.open").count()) throw new Error("fiche encore ouverte"); });
  return `URL ${new URL(page.url()).pathname}`;
});
await timed("Cmd+clic sur un titre (annonce d'origine)", async () => {
  const [popup] = await Promise.all([ctx.waitForEvent("page", { timeout: 15_000 }), firstTitle.click({ modifiers: ["Meta"] })]);
  await popup.waitForLoadState("domcontentloaded", { timeout: 30_000 }).catch(() => {});
  const u = popup.url();
  await popup.close();
  const dialogOpen = (await page.locator(".modal-wrap.open").count()) > 0;
  return `nouvel onglet ${u.slice(0, 70)} · fiche ouverte dans l'onglet de départ : ${dialogOpen ? "OUI (défaut)" : "non"}`;
});
await timed("Affichage : changer le tri", async () => {
  await page.getByRole("button", { name: /^Affichage/ }).click();
  const menu = page.locator(".menu.menu-panel").last();
  await menu.waitFor({ timeout: 5000 });
  const opts = await menu.locator("button, [role=menuitemradio], [role=menuitem], label").allTextContents();
  const pick = menu.locator("button, [role=menuitemradio], [role=menuitem], label").filter({ hasText: /Date|Récent|Échéance|Entreprise/i }).first();
  const before = await page.locator(".jobs-row a[href]").first().textContent();
  await pick.click();
  await page.waitForTimeout(150);
  await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => {});
  const after = await page.locator(".jobs-row a[href]").first().textContent();
  await page.keyboard.press("Escape");
  return `options [${opts.map((o) => o.trim()).filter(Boolean).slice(0, 10).join(" / ")}] · 1re ligne ${before === after ? "inchangée" : "changée"}`;
});
await timed("Filtrer : ouvrir et choisir", async () => {
  await page.getByRole("button", { name: /^Filtrer/ }).click();
  const menu = page.locator(".menu.menu-panel").last();
  await menu.waitFor({ timeout: 5000 });
  const opts = await menu.locator("button, [role=menuitemcheckbox], [role=menuitemradio], label").allTextContents();
  const n0 = await page.locator(".jobs-row").count();
  const t1 = Date.now();
  await menu.locator("button, [role=menuitemradio], [role=menuitemcheckbox], label").filter({ hasText: /^80 et plus/ }).first().click();
  await page.waitForFunction((n) => document.querySelectorAll(".jobs-row").length !== n, n0, { timeout: 20_000 }).catch(() => {});
  const ms = Date.now() - t1;
  const n1 = await page.locator(".jobs-row").count();
  await page.keyboard.press("Escape");
  return `options [${opts.map((o) => o.trim()).filter(Boolean).slice(0, 8).join(" / ")}] · 80+ : ${n0} → ${n1} lignes en ${ms} ms`;
});
await timed("⌘K : ouvrir, chercher « Citadel »", async () => {
  await page.keyboard.press("Meta+k");
  const box = page.locator("[role=dialog] input, [cmdk-input], input[placeholder*=echerch]").first();
  await box.waitFor({ timeout: 5000 });
  const t1 = Date.now();
  await box.fill("Citadel");
  await page.locator("[role=option], [cmdk-item]").first().waitFor({ timeout: 15_000 });
  await page.waitForTimeout(600);
  const n = await page.locator("[role=option], [cmdk-item]").count();
  const first = (await page.locator("[role=option], [cmdk-item]").first().textContent())?.trim().slice(0, 60);
  await page.keyboard.press("Escape");
  return `ouvert, résultats en ${Date.now() - t1} ms · ${n} options · 1re « ${first} »`;
});

await timed("Pipeline (navigation)", async () => {
  await page.locator(`aside a[href="/pipeline"]`).first().click();
  await page.locator("tr[data-app]").first().waitFor({ timeout: 60_000 });
  return `${await page.locator("tr[data-app]").count()} lignes dans l'étape ouverte · onglet « ${(await page.locator("[role=tab][aria-selected=true]").getAttribute("aria-label"))?.slice(0, 60)} »`;
});
await timed("Pipeline : déplacer une candidature (]) — écriture coupée", async () => {
  const row = page.locator("tr[data-app]").first();
  const id = await row.getAttribute("data-app");
  const tabBefore = await page.locator("[role=tab][aria-selected=true]").getAttribute("aria-label");
  // TOUTE écriture coupée pendant ce pas : actions serveur de l'app ET appels POST vers Supabase.
  await page.route(BASE + "/**", (r) => (r.request().method() === "POST" ? r.abort() : r.continue()));
  await page.route(/supabase\.co\//, (r) => (r.request().method() !== "GET" ? r.abort() : r.continue()));
  await row.focus().catch(() => {});
  await row.locator("a, button").first().focus().catch(() => {});
  const t1 = Date.now();
  await page.keyboard.press("]");
  await page.waitForFunction((i) => !document.querySelector(`tr[data-app="${i}"]`), id, { timeout: 5000 }).catch(() => {});
  const moved = Date.now() - t1;
  const gone = !(await page.locator(`tr[data-app="${id}"]`).count());
  await page.waitForTimeout(3500);
  const back = !!(await page.locator(`tr[data-app="${id}"]`).count());
  const toast = (await page.locator("[data-sonner-toast], [role=status], [role=alert]").allTextContents()).map((t) => t.trim()).filter(Boolean).slice(0, 3).join(" | ");
  await page.unroute(BASE + "/**");
  await page.unroute(/supabase\.co\//);
  return `ligne ${gone ? "partie" : "restée"} en ${moved} ms ; 3,5 s après l'échec : ${back ? "revenue" : "absente"} · onglet avant « ${tabBefore?.slice(0, 40)} » ; message « ${toast.slice(0, 160)} »`;
});
await timed("Pipeline : rechargement (vérifier que rien n'a bougé en base)", async () => {
  await page.reload({ waitUntil: "domcontentloaded", timeout: 120_000 });
  await page.locator("tr[data-app]").first().waitFor({ timeout: 60_000 });
  return `rechargé · onglet « ${(await page.locator("[role=tab][aria-selected=true]").getAttribute("aria-label"))?.slice(0, 40)} »`;
});

await timed("Entreprises : filtrer « Citadel »", async () => {
  await page.locator(`aside a[href="/entreprises"]`).first().click();
  const input = page.locator("input[type=search], input[placeholder*=iltrer], input[aria-label*=iltrer]").first();
  await input.waitFor({ timeout: 60_000 });
  const rows0 = await page.locator("table tbody tr").count();
  const t1 = Date.now();
  await input.fill("Citadel");
  await page.waitForTimeout(300);
  const rows1 = await page.locator("table tbody tr").count();
  return `${rows0} → ${rows1} lignes en ${Date.now() - t1} ms`;
});
await timed("Courrier : « À vérifier », ouvrir un e-mail", async () => {
  await page.locator(`aside a[href="/courrier"]`).first().click();
  const sel = page.locator("main select").first();
  await sel.waitFor({ timeout: 60_000 });
  const opts = await sel.locator("option").allTextContents();
  const first = page.locator("main button").filter({ hasText: /\d{1,2} \w+\.? à \d/ }).first();
  await first.click();
  await page.waitForTimeout(800);
  const pane = (await page.locator(".mail-pane, [role=region], aside.mail-pane").first().innerText().catch(() => "")).slice(0, 120).replace(/\s+/g, " ");
  return `filtres [${opts.join(" / ")}] · volet « ${pane} »`;
});
await timed("Retour arrière (×2)", async () => {
  await page.goBack({ waitUntil: "commit" });
  await page.waitForTimeout(400);
  const a = new URL(page.url()).pathname;
  await page.goBack({ waitUntil: "commit" });
  await page.locator("h1").first().waitFor({ timeout: 30_000 });
  return `${a} puis ${new URL(page.url()).pathname} · h1 « ${(await page.locator("h1").first().textContent())?.trim()} »`;
});
await timed("Rechargement de la page courante", async () => {
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.locator("h1").first().waitFor({ timeout: 60_000 });
  return new URL(page.url()).pathname;
});

writeFileSync(`${OUT}/results.json`, JSON.stringify({ res, problems, actions }, null, 2));
console.log("\nProblèmes :");
for (const p of [...new Set(problems)]) console.log("  " + p);
console.log("\nActions serveur :");
for (const a of actions) console.log("  " + a);
await browser.close();
console.log("session fermée", await revoke(s.accessToken));
