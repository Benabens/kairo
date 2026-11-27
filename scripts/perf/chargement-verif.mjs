// Vérifie que les fenêtres chargées à part (palette ⌘K, fiche d'une offre, fiche d'un contact) s'ouvrent comme avant
// (chantier chargement, 27/11/2026). Build de production du banc, un seul Chrome.
//
//   node scripts/perf/chargement-verif.mjs [base]
//
// Deux cas : « au repos » (3,5 s après le chargement : les morceaux sont préchargés, l'ouverture doit être immédiate) et
// « tout de suite » (clic 150 ms après l'affichage : la fenêtre doit s'ouvrir quand même, au pire avec son squelette).
// « Tout de suite » peut échouer une fois sur quelques passes, sur main aussi : un ⌘K pressé avant l'hydratation est perdu.
// Imprime, pour chaque cas, le temps clic → fenêtre ouverte et → contenu, les morceaux JS chargés après l'affichage,
// et les erreurs de la page. Code de sortie 1 si une fenêtre ne s'ouvre pas ou si la page a levé une erreur.
import puppeteer from "puppeteer-core";

const BASE = process.argv[2] ?? "http://localhost:3151";
const SIM = process.env.KAIRO_SIM_URL ?? "http://127.0.0.1:54512";
const OWNER = process.env.KAIRO_OWNER_EMAIL ?? "abensur.benjamin@gmail.com";
const CHROME = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, defaultViewport: { width: 1440, height: 900 } });
const page = await browser.newPage();
await page.setBypassCSP(true);
const errors = [];
page.on("pageerror", (e) => errors.push(`pageerror ${e.message.slice(0, 200)}`));
// Vercel Web Analytics n'existe pas hors de Vercel : son script absent n'est pas une erreur de l'app.
page.on("console", (m) => { if (m.type() === "error" && !/insights|Failed to load resource/.test(m.text())) errors.push(`console ${m.text().slice(0, 200)}`); });
let lateChunks = [];
page.on("requestfinished", (r) => { if (r.url().includes("/_next/static/chunks/") && r.url().endsWith(".js")) lateChunks.push(r.url().split("/").pop()); });

await page.goto(`${BASE}/login`, { waitUntil: "domcontentloaded" });
await page.type('input[type="email"]', OWNER);
await page.evaluate(() => [...document.querySelectorAll("button")].find((b) => /^Recevoir (un|le) lien/.test(b.textContent.trim()))?.click());
await page.waitForSelector(".login-msg", { timeout: 20000 });
const mails = (await (await fetch(`${SIM}/__mailbox`)).json()).filter((m) => m.to === OWNER);
await page.goto(mails.at(-1).link, { waitUntil: "domcontentloaded" });
await page.evaluate(() => [...document.querySelectorAll("button")].find((b) => /Continuer|Se connecter|Entrer|Confirmer/.test(b.textContent))?.click());
await page.waitForFunction(() => !location.pathname.startsWith("/auth") && !location.pathname.startsWith("/login"), { timeout: 30000 });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, arg, timeout = 5000) => { const t = Date.now(); await page.waitForFunction(fn, { timeout, polling: "raf" }, arg); return Date.now() - t; };
let failed = false;
const report = (label, value) => console.log(`${label.padEnd(46)} ${value}`);

async function scenario(when) {
  const wait = when === "repos" ? 3500 : 150;
  // Palette ⌘K
  lateChunks = [];
  await page.goto(`${BASE}/inbox`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector(".sidebar .side-link");
  await sleep(wait);
  const chunksAtIdle = lateChunks.length;
  const t0 = Date.now();
  await page.keyboard.down("Meta"); await page.keyboard.press("k"); await page.keyboard.up("Meta");
  try {
    const open = await until(() => document.querySelector(".cmdk input") !== null);
    await page.keyboard.type("an");
    const typed = await until(() => document.querySelectorAll(".cmdk [cmdk-item]").length > 0);
    await page.keyboard.press("Escape");
    const closed = await until(() => document.querySelector(".cmdk") === null);
    report(`[${when}] ⌘K → palette`, `${open} ms (${Date.now() - t0 - typed - closed} ms jusqu'à la saisie), résultats ${typed} ms, Échap ferme ${closed} ms`);
  } catch { failed = true; report(`[${when}] ⌘K → palette`, "ÉCHEC"); }

  // Fiche d'une offre (clic sur une rangée de l'Inbox)
  await page.goto(`${BASE}/inbox`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector(".feed-row", { timeout: 15000 });
  await sleep(wait);
  await page.evaluate(() => (document.querySelector(".feed-row .f-title, .feed-row a, .feed-row"))?.click());
  try {
    const shown = await until(() => document.querySelector(".modal-wrap.open .modal") !== null);
    const body = await until(() => document.querySelector(".modal-wrap.open .modal-body.fiche") && !document.querySelector(".modal-wrap.open [aria-label='Chargement de la fiche']"));
    report(`[${when}] Inbox › offre → fiche`, `fenêtre ${shown} ms, corps ${shown + body} ms, adresse ${new URL(page.url()).pathname.slice(0, 16)}…`);
    await page.keyboard.press("Escape");
    await until(() => document.querySelector(".modal-wrap.open") === null);
  } catch { failed = true; report(`[${when}] Inbox › offre → fiche`, "ÉCHEC"); }

  // Fiche d'un contact (Réseau)
  await page.goto(`${BASE}/reseau`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector(".r-list li", { timeout: 15000 }).catch(() => {});
  await sleep(wait);
  const contact = await page.$(".r-list li button, .r-list li a, .r-list li");
  if (!contact) { report(`[${when}] Réseau › contact → fiche`, "aucun contact dans le banc"); }
  else {
    await contact.click();
    try {
      const shown = await until(() => document.querySelector(".modal-wrap.open .r-modal") !== null);
      report(`[${when}] Réseau › contact → fiche`, `${shown} ms`);
      await page.keyboard.press("Escape");
      await until(() => document.querySelector(".modal-wrap.open") === null);
    } catch { failed = true; report(`[${when}] Réseau › contact → fiche`, "ÉCHEC"); }
  }
  report(`[${when}] morceaux JS chargés après l'affichage`, `${chunksAtIdle} avant le 1er clic`);
}

await scenario("repos");
await scenario("tout de suite");
report("erreurs de la page", errors.length ? errors.join(" | ") : "aucune");
await browser.close();
process.exit(failed || errors.length ? 1 : 0);
