// Banc « données » (27/11/2026, chantier perf-donnees) : ce que chaque écran demande à la base, dans le BUILD DE
// PRODUCTION servi par scripts/perf/fluidite-bench.sh. Un seul navigateur.
//
//   node donnees-screens.mjs [base] [passes] [étiquette]   (défaut : http://localhost:3121, 3)
//   KAIRO_SIM_URL=<faux Supabase> (défaut http://127.0.0.1:54482) ; KAIRO_DONNEES_ONLY=/cv,/reglages pour un sous-ensemble.
//
// Pour chaque écran : on charge /inbox à neuf (cache des écrans vide), puis on clique le lien de la barre latérale
// (navigation du routeur, celle de la vraie vie) et on attend l'écran fini (adresse, plus de squelette, réseau calme).
// Colonnes (médiane des passes) :
//   req     requêtes PostgREST pendant l'interaction (navigation RSC + lectures du navigateur au montage)
//   vagues  profondeur de la chaîne : une requête partie après la fin d'une autre est une vague de plus
//   ko      octets reçus de PostgREST
//   base    première requête partie → dernière finie (ms), délai du banc compris
//   fini    clic → écran fini (ms)
//   sk      passes où un squelette (.sk) était encore là 50 ms après l'arrivée de l'adresse
// Le détail de la dernière passe (chemin, vague, octets) va dans le .json.
import { chromium } from "playwright";
import { writeFileSync } from "node:fs";

const BASE = process.argv[2] ?? "http://localhost:3121";
const RUNS = Number(process.argv[3] ?? 3);
const LABEL = process.argv[4] ?? "";
const SIM = process.env.KAIRO_SIM_URL ?? "http://127.0.0.1:54482";
const OWNER = process.env.KAIRO_OWNER_EMAIL ?? "abensur.benjamin@gmail.com";
const ONLY = process.env.KAIRO_DONNEES_ONLY?.split(",");

const SCREENS = [
  "/", "/pipeline", "/entreprises", "/labos", "/echeances", "/entretiens", "/entrainement", "/leviers", "/cv",
  "/reseau", "/reglages", "/courrier",
].filter((h) => !ONLY || ONLY.includes(h));

const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, bypassCSP: true });
const page = await ctx.newPage();
const trace = async (reset = true) => (await fetch(`${SIM}/__trace${reset ? "?reset=1" : ""}`)).json();

await page.goto(`${BASE}/login`, { waitUntil: "domcontentloaded" });
await page.getByLabel("Adresse email").fill(OWNER);
await page.getByRole("button", { name: /^Recevoir (un|le) lien/ }).click();
await page.waitForSelector(".login-msg", { timeout: 20000 });
const mails = (await (await fetch(`${SIM}/__mailbox`)).json()).filter((m) => m.to === OWNER);
await page.goto(mails.at(-1).link, { waitUntil: "domcontentloaded" });
const confirm = page.getByRole("button", { name: /Continuer|Se connecter|Entrer|Confirmer/ });
if (await confirm.count()) await confirm.first().click();
await page.waitForURL((u) => !u.pathname.startsWith("/auth") && !u.pathname.startsWith("/login"), { timeout: 30000 });

/** Profondeur de chaîne : vague(r) = 1 + max(vague(q)) sur les q finies avant le départ de r. */
function waves(list) {
  const rs = [...list].sort((a, b) => a.at - b.at);
  for (const r of rs) r.wave = 1 + Math.max(0, ...rs.filter((q) => q !== r && q.end != null && q.end <= r.at).map((q) => q.wave ?? 1));
  return rs;
}
/** Réseau calme : aucune requête PostgREST ni RSC/lecture depuis `quiet` ms, et plus de squelette. */
async function settle(quiet = 600, max = 15000) {
  const t0 = Date.now();
  let last = Date.now();
  let seen = 0;
  while (Date.now() - t0 < max) {
    const n = (await trace(false)).length + pending;
    if (n !== seen) { seen = n; last = Date.now(); }
    const sk = await page.locator(".sk, .sk-page").count();
    if (pending === 0 && sk === 0 && Date.now() - last >= quiet) return Date.now() - t0;
    await page.waitForTimeout(50);
  }
  return null;
}
// Une erreur de page (promesse rejetée, rendu cassé) invalide la mesure : elle est comptée et affichée.
const pageErrors = [];
page.on("pageerror", (err) => pageErrors.push(`${page.url()} : ${err.message}`));
let pending = 0;
page.on("request", () => { pending++; });
page.on("requestfinished", () => { pending--; });
page.on("requestfailed", () => { pending--; });

/** Chargement complet d'un document (layout du shell + page), cache des écrans vide. */
async function docLoad(href) {
  await page.mouse.move(0, 0);
  await trace(true);
  const t0 = Date.now();
  await page.goto(`${BASE}${href}`, { waitUntil: "load" });
  await settle();
  const list = waves(await trace(true));
  const first = Math.min(...list.map((r) => r.at));
  const last = Math.max(...list.map((r) => r.end ?? r.at));
  return { href: `doc ${href}`, req: list.length, waves: Math.max(0, ...list.map((r) => r.wave)), kb: Math.round(list.reduce((s, r) => s + (r.bytes ?? 0), 0) / 1024),
    db: list.length ? last - first : 0, done: Math.max(Date.now() - t0 - 600, 0), sk: false,
    detail: list.map((r) => ({ wave: r.wave, method: r.method, path: r.path, query: r.query, kb: Math.round((r.bytes ?? 0) / 102.4) / 10, ms: r.ms_db, t: r.at - t0 })) };
}

const median = (xs) => { const v = xs.filter((x) => x != null).sort((a, b) => a - b); return v.length ? v[Math.floor(v.length / 2)] : null; };
const results = [];
// KAIRO_DONNEES_DOCS=/leviers/vues-en-vrai,/entrainement/serie : pages hors barre latérale, chargées en document.
const DOCS = process.env.KAIRO_DONNEES_DOCS?.split(",").filter(Boolean) ?? [];
for (let run = 1; run <= RUNS; run++) {
  if (!ONLY) results.push({ run, ...(await docLoad("/inbox")) });
  for (const href of DOCS) results.push({ run, ...(await docLoad(href)) });
  for (const href of SCREENS) {
    await page.goto(`${BASE}/inbox`, { waitUntil: "load" });
    await page.waitForSelector(".sidebar .side-link");
    await settle(400);
    await page.mouse.move(0, 0); // aucun survol : le préchargement à l'approche fausserait le compte
    await page.waitForTimeout(100);
    await trace(true);
    const t0 = Date.now();
    let sk = false;
    await page.locator(`.sidebar a.side-link[href="${href}"]`).first().click();
    await page.waitForFunction((h) => location.pathname === h, href, { timeout: 15000 });
    await page.waitForTimeout(50);
    sk = (await page.locator(".sk, .sk-page").count()) > 0;
    await settle();
    // fini = dernier changement utile : on prend la fin de la dernière requête si elle est après l'adresse.
    const list = waves(await trace(true));
    const done = Math.max(Date.now() - t0 - 600, 0);
    const first = Math.min(...list.map((r) => r.at));
    const last = Math.max(...list.map((r) => r.end ?? r.at));
    results.push({
      run, href, req: list.length, waves: Math.max(0, ...list.map((r) => r.wave)), kb: Math.round(list.reduce((s, r) => s + (r.bytes ?? 0), 0) / 1024),
      db: list.length ? last - first : 0, done, sk,
      detail: list.map((r) => ({ wave: r.wave, method: r.method, path: r.path, query: r.query, kb: Math.round((r.bytes ?? 0) / 102.4) / 10, ms: r.ms_db, t: r.at - t0 })),
    });
  }
}
await browser.close();

const lines = [`# donnees-screens ${LABEL} · ${BASE} · ${RUNS} passes · ${new Date().toISOString()}`,
  "écran                          req  vagues   ko   base   fini  sk"];
for (const href of [...(ONLY ? [] : ["doc /inbox"]), ...DOCS.map((d) => `doc ${d}`), ...SCREENS]) {
  const rs = results.filter((r) => r.href === href);
  lines.push(`${href.padEnd(30)} ${String(median(rs.map((r) => r.req))).padStart(4)} ${String(median(rs.map((r) => r.waves))).padStart(6)} ${String(median(rs.map((r) => r.kb))).padStart(5)} ${String(median(rs.map((r) => r.db))).padStart(6)} ${String(median(rs.map((r) => r.done))).padStart(6)}  ${rs.filter((r) => r.sk).length}/${rs.length}`);
}
lines.push(`erreurs de page : ${pageErrors.length}`, ...pageErrors.slice(0, 10).map((e) => `  ${e}`));
const txt = lines.join("\n");
console.log(txt);
if (LABEL) {
  writeFileSync(`donnees-${LABEL}.txt`, txt + "\n");
  writeFileSync(`donnees-${LABEL}.json`, JSON.stringify(results.filter((r) => r.run === RUNS), null, 1));
}
