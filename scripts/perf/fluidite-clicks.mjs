// Banc « fluidité » (24/11/2026) : ce que voit l'œil à chaque clic, dans le BUILD DE PRODUCTION servi par
// scripts/perf/fluidite-bench.sh (base locale, faux Supabase avec un délai par requête). Un seul navigateur.
//
//   node fluidite-clicks.mjs [base] [passes] [étiquette]     (défaut : http://localhost:3121, 5)
//   KAIRO_FLUIDITE_PAUSE=<ms> entre deux clics (250 rapide, 2500 calme) ; KAIRO_FLUIDITE_HOVER=<ms> de visée avant un clic.
//   CHROME=<chrome-headless-shell> si le Chromium de Playwright n'est pas celui installé.
//
// Pour chaque interaction, médiane des passes :
//   feedback   clic → premier changement du DOM (≈ la première image qui répond au clic), délai de Playwright compris
//   press      appui réel (pointerdown) → premier changement du DOM après lui : la réponse que voit la personne
//   done       clic → l'état final est à l'écran (adresse + repère de la page, sans squelette)
//   squelette  passes où un squelette de chargement (.sk) s'est montré entre les deux
//   rsc        requêtes au serveur de l'app (navigation RSC, actions serveur) pendant l'interaction
//   rest       requêtes à la base (PostgREST) pendant l'interaction
//   cls        décalages de mise en page cumulés (layout-shift) pendant l'interaction
// Sidebar : la géométrie du bouton et du premier lien image par image, pendant le dépliage.
import { chromium } from "playwright";
import { writeFileSync } from "node:fs";

const BASE = process.argv[2] ?? "http://localhost:3121";
const RUNS = Number(process.argv[3] ?? 5);
const LABEL = process.argv[4] ?? "";
const SIM = process.env.KAIRO_SIM_URL ?? "http://127.0.0.1:54482";
const OWNER = process.env.KAIRO_OWNER_EMAIL ?? "abensur.benjamin@gmail.com";

const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
// CSP contournée : celle de l'app n'autorise que *.supabase.co, pas le faux Supabase local.
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, bypassCSP: true });
const page = await ctx.newPage();

// Requêtes au serveur de l'app pendant l'interaction (rendu RSC, actions serveur, lectures /lecture/<nom>), hors préchargements.
let rsc = 0;
const isApp = (r) => { const u = new URL(r.url()); return u.origin === new URL(BASE).origin && (u.searchParams.has("_rsc") || u.pathname.startsWith("/lecture/") || r.headers()["next-action"] || r.headers()["rsc"]); };
page.on("request", (r) => { if (isApp(r) && !r.headers()["next-router-prefetch"]) rsc++; });
// KAIRO_FLUIDITE_DEBUG=1 : requêtes et erreurs de la page, imprimées quand une interaction est perdue.
const debugLog = [];
if (process.env.KAIRO_FLUIDITE_DEBUG) {
  page.on("request", (r) => { if (isApp(r)) debugLog.push(`${Date.now() % 100000} → ${r.method()} ${new URL(r.url()).pathname}${new URL(r.url()).search} ${r.headers()["next-router-prefetch"] ? "(préchargement)" : ""}${r.headers()["next-action"] ? " action" : ""}`); });
  page.on("requestfinished", async (r) => { if (isApp(r)) debugLog.push(`${Date.now() % 100000} ← ${(await r.response())?.status()} ${new URL(r.url()).pathname}`); });
  page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") debugLog.push(`console.${m.type()} ${m.text().slice(0, 300)}`); });
  page.on("pageerror", (e) => debugLog.push(`pageerror ${e.message.slice(0, 300)}`));
}
const trace = async (reset = true) => (await fetch(`${SIM}/__trace${reset ? "?reset=1" : ""}`)).json();

// ── Connexion par le lien du faux Auth ─────────────────────────────────────────────────────────────
await page.goto(`${BASE}/login`, { waitUntil: "domcontentloaded" });
await page.getByLabel("Adresse email").fill(OWNER);
await page.getByRole("button", { name: /^Recevoir (un|le) lien/ }).click();
await page.waitForSelector(".login-msg", { timeout: 20000 });
const mails = (await (await fetch(`${SIM}/__mailbox`)).json()).filter((m) => m.to === OWNER);
await page.goto(mails.at(-1).link, { waitUntil: "domcontentloaded" });
const confirm = page.getByRole("button", { name: /Continuer|Se connecter|Entrer|Confirmer/ });
if (await confirm.count()) await confirm.first().click();
await page.waitForURL((u) => !u.pathname.startsWith("/auth") && !u.pathname.startsWith("/login"), { timeout: 30000 });
await page.goto(`${BASE}/inbox`, { waitUntil: "load" });
await page.waitForSelector(".sidebar .side-link");

// Sonde installée dans chaque document (survit à un rechargement) : premier changement du DOM après le clic,
// squelette vu, décalages de mise en page.
const PROBE = () => {
  window.__probe = {
    arm() {
      // `down` : l'appui réel (pointerdown) ; `afterDown` : la première image changée après lui — la réponse
      // vue par la personne, sans le délai propre à Playwright (attente que la cible soit stable, aller-retour).
      const p = (window.__probe.cur = { t0: performance.now(), first: null, down: null, afterDown: null, skeleton: false, cls: 0 });
      p.onDown = () => { if (p.down === null) p.down = performance.now(); };
      document.addEventListener("pointerdown", p.onDown, true);
      p.mo = new MutationObserver((list) => {
        const t = performance.now();
        for (const m of list) {
          const el = m.target.nodeType === 1 ? m.target : m.target.parentElement;
          if (el?.closest?.(".side-tip")) continue; // la bulle du bouton n'est pas une réponse au clic
          if (p.first === null) p.first = t;
          if (p.down !== null && p.afterDown === null) p.afterDown = t;
          for (const n of m.addedNodes) if (n.nodeType === 1 && (n.matches(".sk, .sk-page") || n.querySelector(".sk, .sk-page"))) p.skeleton = true;
        }
      });
      p.mo.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
      p.po = new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) p.cls += e.value; });
      p.po.observe({ type: "layout-shift" });
    },
    stop() {
      const p = window.__probe.cur;
      if (!p) return { feedback: null, skeleton: false, cls: 0 };
      p.mo.disconnect();
      p.po.disconnect();
      document.removeEventListener("pointerdown", p.onDown, true);
      return {
        feedback: p.first === null ? null : Math.round(p.first - p.t0),
        press: p.afterDown === null || p.down === null ? null : Math.round(p.afterDown - p.down),
        skeleton: p.skeleton,
        cls: Number(p.cls.toFixed(4)),
      };
    },
  };
};
await page.addInitScript(PROBE);
await page.evaluate(PROBE);

// Pause entre deux clics (ms) : 250 = quelqu'un qui enchaîne les écrans, 2500 = quelqu'un qui lit d'abord.
const PAUSE = Number(process.env.KAIRO_FLUIDITE_PAUSE ?? 250);
// KAIRO_FLUIDITE_HOVER=<ms> : avant chaque clic de la sidebar, le pointeur s'attarde sur le lien ce temps-là (hors
// chronomètre), comme une main qui vise avant de cliquer. 0 (défaut) : le clic arrive d'un coup.
const HOVER = Number(process.env.KAIRO_FLUIDITE_HOVER ?? 0);

/**
 * Un clic mesuré : `act` clique, `ready` attend l'état final. Une navigation qui n'aboutit pas en 10 s est
 * comptée PERDUE (`lost`), puis l'écran attendu est rechargé (`recover`) pour continuer.
 */
async function measure(name, act, ready, recover, approach) {
  await page.waitForTimeout(PAUSE);
  if (approach) await approach();
  await trace(true);
  rsc = 0;
  await page.evaluate(() => window.__probe.arm());
  debugLog.length = 0;
  const t0 = Date.now();
  await act();
  let lost = false;
  try {
    await ready();
  } catch {
    lost = true;
  }
  const done = lost ? null : Date.now() - t0;
  await page.waitForTimeout(80);
  const p = await page.evaluate(() => window.__probe.stop()).catch(() => ({ feedback: null, press: null, skeleton: false, cls: 0 }));
  const rest = (await trace(true)).length;
  if (lost && recover) {
    const h1 = await page.evaluate(() => [...document.querySelectorAll(".main h1")].map((h) => h.textContent.trim()).join(" / ")).catch(() => "?");
    console.error(`perdue : ${name} (adresse ${new URL(page.url()).pathname}, titre « ${h1} »)`);
    if (process.env.KAIRO_FLUIDITE_DEBUG) {
      console.error(debugLog.splice(0).join("\n"));
      console.error(await page.evaluate(() => [...document.querySelectorAll(".main .sk-page")].map((sk) => {
        const chain = [];
        for (let e = sk; e && e !== document.body; e = e.parentElement) chain.push(`${e.tagName.toLowerCase()}.${[...e.classList].join(".")}${e.style.display ? `[display:${e.style.display}]` : ""}`);
        const h1 = document.querySelector(".main h1");
        return `squelette visible=${sk.getBoundingClientRect().height > 0} ; chaîne ${chain.join(" < ")} ; h1 visible=${h1 ? h1.getBoundingClientRect().height > 0 : "?"}`;
      }).join("\n")).catch((e) => String(e)));
    }
    await page.goto(`${BASE}${recover}`, { waitUntil: "load" });
    await page.waitForFunction(() => !document.querySelector(".main .sk-page"), null, { timeout: 30000 });
  }
  return { name, feedback: p.feedback, press: p.press ?? null, done, lost, skeleton: p.skeleton, rsc, rest, cls: p.cls };
}

// Fini = le bon titre (h1) est à l'écran et le squelette générique de chargement (loading.tsx) a disparu.
const noSkeleton = () => page.waitForFunction(() => !document.querySelector(".main .sk-page"), null, { timeout: 10000 });
const titled = (title) => () =>
  page.waitForFunction((t) => !document.querySelector(".main .sk-page") && [...document.querySelectorAll(".main h1")].some((h) => h.textContent.trim().startsWith(t)), title, { timeout: 10000 });

// Les écrans de la sidebar, dans l'ordre, avec le titre qui dit que l'écran est là.
const SCREENS = [
  { href: "/", title: "Aujourd'hui" },
  { href: "/inbox", title: "Inbox" },
  { href: "/pipeline", title: "Pipeline" },
  { href: "/entreprises", title: "Entreprises" },
  { href: "/labos", title: "Labos" },
  { href: "/echeances", title: "Échéances" },
  { href: "/entretiens", title: "Entretiens" },
  { href: "/entrainement", title: "Où j'en suis" },
  { href: "/leviers", title: "Leviers" },
  { href: "/cv", title: "Mon CV" },
  { href: "/reseau", title: "Réseau" },
  { href: "/reglages", title: "Réglages" },
];

const rows = [];
// KAIRO_FLUIDITE_ONLY=nav,categorie,onglet,deplier,sidebar : ne mesurer que ces parties (défaut : tout).
const ONLY = process.env.KAIRO_FLUIDITE_ONLY?.split(",");
const want = (part) => !ONLY || ONLY.includes(part);
const side = (href) => page.locator(`.sidebar a.side-link[href="${href}"]`);
// L'adresse lue dans la page : une navigation côté client (pushState) ne déclenche aucun « load ».
const at = (href) => () => page.waitForFunction((h) => location.pathname === h, href, { timeout: 10000 });

for (let run = 0; run < RUNS; run++) {
  // 1. Écran à écran par la sidebar (premier passage = froid pour ce passage, le 2e tour = revisite).
  for (const lap of want("nav") ? ["1re visite", "revisite"] : []) {
    for (const s of SCREENS) {
      const here = new URL(page.url()).pathname;
      if (here === s.href) continue;
      rows.push({
        run, lap, ...(await measure(`nav ${s.href}`, () => side(s.href).click(), async () => { await at(s.href)(); await titled(s.title)(); }, s.href,
          HOVER ? async () => { await side(s.href).hover(); await page.waitForTimeout(HOVER); } : undefined)),
      });
    }
  }
  // 2. Entraînement › Entretien technique : de compétence en compétence (les exemples de Ben).
  if (!want("categorie") && !want("onglet")) continue;
  await page.goto(`${BASE}/entrainement/technique`, { waitUntil: "load" });
  await titled("Entretien technique")();
  for (const label of want("categorie") ? ["C++", "Calcul mental", "Estimation", "Finance et marchés", "Probabilités"] : []) {
    const link = page.locator(".ivq-facets a", { hasText: label }).first();
    if (!(await link.count())) continue;
    rows.push({
      run, lap: "catégorie",
      ...(await measure(`facette ${label}`, () => link.click(), () =>
        page.waitForFunction((l) => [...document.querySelectorAll(".ivq-facets a[aria-current]")].some((a) => a.textContent.includes(l)), label, { timeout: 10000 }).then(noSkeleton), "/entrainement/technique")),
    });
  }
  // 3. Onglets d'espace.
  for (const sp of want("onglet") ? ["fit", "code", "technique"] : []) {
    rows.push({
      run, lap: "onglet",
      ...(await measure(`onglet ${sp}`, () => page.locator(`.ivq-tabs a[href^="/entrainement/${sp}"]`).click(), async () => { await at(`/entrainement/${sp}`)(); await titled({ fit: "Entretien fit", code: "Code", technique: "Entretien technique" }[sp])(); }, `/entrainement/${sp}`)),
    });
  }
}

// 4. Dépliages : un groupe replié de l'Inbox, le pli « Texte de l'annonce » d'une candidature.
for (let run = 0; run < (want("deplier") ? RUNS : 0); run++) {
  await page.goto(`${BASE}/inbox`, { waitUntil: "load" });
  await titled("Inbox")();
  await page.waitForSelector(".feed-group .group-head", { timeout: 15000 }).catch(() => {});
  // Le premier groupe déplié : on le replie (immédiat), puis on le redéplie (attend la lecture de la vue).
  const head = page.locator(".feed-group .group-head[aria-expanded=true]").first();
  if (await head.count()) {
    const label = (await head.locator(":scope").evaluate((h) => [...h.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join("").trim()));
    const headOf = `[...document.querySelectorAll(".feed-group .group-head")].find((h) => [...h.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim() === L))`;
    rows.push({ run, lap: "déplier", ...(await measure(`Inbox : replier « ${label} »`, () => head.click(), () => page.waitForFunction(new Function("L", `const h = ${headOf}; return h && h.getAttribute("aria-expanded") === "false";`), label, { timeout: 10000 }), "/inbox")) });
    const again = page.locator(".feed-group .group-head", { hasText: label }).first();
    rows.push({ run, lap: "déplier", ...(await measure(`Inbox : déplier « ${label} »`, () => again.click(), () => page.waitForFunction(new Function("L", `const h = ${headOf}; return h && h.getAttribute("aria-expanded") === "true" && h.parentElement.querySelectorAll(".feed-row").length > 0;`), label, { timeout: 10000 }), "/inbox")) });
  }
  // Pipeline : la fiche d'une candidature, puis son pli « Texte de l'annonce ».
  await page.goto(`${BASE}/pipeline`, { waitUntil: "load" });
  await titled("Pipeline")();
  const card = page.locator("[role=tabpanel] tr.ent-row .ent-title-btn").first();
  if (await card.count()) {
    rows.push({
      run, lap: "déplier",
      ...(await measure("Pipeline : ouvrir une fiche", () => card.click(), () => page.waitForSelector(".m-annonce summary", { timeout: 10000 }), "/pipeline")),
    });
    const sum = page.locator(".m-annonce summary").first();
    if (await sum.count()) {
      rows.push({
        run, lap: "déplier",
        ...(await measure("Fiche : déplier « Texte de l'annonce »", () => sum.click(), () =>
          page.waitForFunction(() => { const d = document.querySelector(".m-annonce"); return d?.open && d.children.length > 1 && !d.querySelector("[role=status]"); }, null, { timeout: 10000 }))),
      });
    }
    await page.keyboard.press("Escape");
  }
}

// 5. Sidebar : replier puis déplier au clic, géométrie image par image.
async function foldFrames(target, windowMs = 420) {
  return page.evaluate(async ([target, windowMs]) => {
    const btn = document.querySelector(".side-toggle");
    const link = document.querySelector(".sidebar .side-link");
    const label = link.querySelector(".side-label");
    const main = document.querySelector(".main");
    const frames = [];
    const snap = () => {
      const b = btn.getBoundingClientRect(), l = link.getBoundingClientRect(), m = main.getBoundingClientRect();
      frames.push({ t: Math.round(performance.now() - t0), btnX: Math.round(b.x), btnY: Math.round(b.y), btnVisible: b.width > 0 && b.right <= document.querySelector(".sidebar").getBoundingClientRect().right + 0.5, linkY: Math.round(l.y), linkH: Math.round(l.height), labelOpacity: Number(getComputedStyle(label).opacity).toFixed(2), labelClipped: label.scrollWidth > label.clientWidth + 1, mainX: Math.round(m.x) });
    };
    const t0 = performance.now();
    snap();
    btn.click();
    await new Promise((res) => {
      const tick = () => { snap(); if (performance.now() - t0 < windowMs) requestAnimationFrame(tick); else res(); };
      requestAnimationFrame(tick);
    });
    const jump = (k) => Math.max(0, ...frames.slice(1).map((f, i) => Math.abs(f[k] - frames[i][k])));
    return { target, frames: frames.length, btnFirstJumpX: Math.abs(frames[1].btnX - frames[0].btnX), btnMaxJumpX: jump("btnX"), btnMaxJumpY: jump("btnY"), btnHiddenFrames: frames.filter((f) => !f.btnVisible).length, linkMaxJumpY: jump("linkY"), linkHeights: [...new Set(frames.map((f) => f.linkH))], clippedLabelFrames: frames.filter((f) => f.labelClipped && f.labelOpacity > 0).length, first: frames[0], last: frames.at(-1) };
  }, [target, windowMs]);
}
// Au ralenti (×0,1, le réglage « vitesse des animations » de DevTools) : le navigateur sans écran rend en
// logiciel, ~1 image / 100 ms ; au ralenti, l'écart entre deux images mesure la courbe, pas la machine.
// `flip: false` coupe le glissement (aiapply.css, side-flip) : c'est le comportement d'avant.
const cdp = await ctx.newCDPSession(page);
async function slowFold(target, flip) {
  await cdp.send("Animation.enable");
  await cdp.send("Animation.setPlaybackRate", { playbackRate: 0.1 });
  if (!flip) await page.evaluate(() => { const st = document.createElement("style"); st.id = "__noflip"; st.textContent = ":root[data-sidebar-flip] .sbar * { animation-name: none !important; }"; document.head.append(st); });
  const r = await foldFrames(target, 2600);
  await cdp.send("Animation.setPlaybackRate", { playbackRate: 1 });
  await page.evaluate(() => document.getElementById("__noflip")?.remove());
  // Le délai de fin (260 ms, lib/sidebar-client.ts) ne ralentit pas : attendre que tout soit posé.
  await page.waitForTimeout(400);
  return { ...r, target: `${target} ×0,1 ${flip ? "glissement" : "sans glissement (avant)"}` };
}
const sidebar = [];
await page.goto(`${BASE}/inbox`, { waitUntil: "load" });
await page.waitForSelector(".side-toggle");
for (let i = 0; i < (want("sidebar") ? 3 : 0); i++) {
  sidebar.push(await foldFrames("replier"));
  await page.waitForTimeout(400);
  sidebar.push(await foldFrames("déplier"));
  await page.waitForTimeout(400);
}
for (const flip of want("sidebar") ? [false, true] : []) {
  sidebar.push(await slowFold("replier", flip));
  sidebar.push(await slowFold("déplier", flip));
}

await browser.close();

const med = (a) => { const s = a.filter((x) => typeof x === "number").sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };
const groups = new Map();
for (const r of rows) {
  const k = `${r.lap} · ${r.name}`;
  if (!groups.has(k)) groups.set(k, []);
  groups.get(k).push(r);
}
const summary = [...groups].map(([k, g]) => ({
  interaction: k,
  feedback: med(g.map((r) => r.feedback)), press: med(g.map((r) => r.press)), done: med(g.map((r) => r.done)),
  perdues: g.filter((r) => r.lost).length, squelette: `${g.filter((r) => r.skeleton).length}/${g.length}`, rsc: med(g.map((r) => r.rsc)), rest: med(g.map((r) => r.rest)), cls: med(g.map((r) => r.cls)),
}));
console.table(summary);
const sb = sidebar.map(({ target, btnFirstJumpX, btnMaxJumpX, btnMaxJumpY, btnHiddenFrames, linkMaxJumpY, linkHeights, clippedLabelFrames, frames }) => ({ target, frames, btnFirstJumpX, btnMaxJumpX, btnMaxJumpY, btnHiddenFrames, linkMaxJumpY, linkHeights: linkHeights.join("/"), clippedLabelFrames }));
console.table(sb);
const out = `${process.env.KAIRO_FLUIDITE_OUT ?? "."}/fluidite-clicks${LABEL ? "-" + LABEL : ""}.json`;
writeFileSync(out, JSON.stringify({ base: BASE, runs: RUNS, label: LABEL, at: new Date().toISOString(), summary, sidebar: sb, rows }, null, 1));
console.log("→", out);
