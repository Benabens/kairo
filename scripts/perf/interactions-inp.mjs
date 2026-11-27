// Banc « interactions » (27/11/2026) : ce que coûte CHAQUE interaction au fil principal (la tâche du geste et la frame
// qui suit, lue dans une trace CDP), dans le BUILD DE PRODUCTION servi par scripts/perf/fluidite-bench.sh. L'INP
// d'Event Timing est relevé à côté, pas retenu : en headless, son délai de présentation est du bruit (README).
// Un seul navigateur headless.
//
//   node interactions-inp.mjs [base] [passes] [étiquette]
//   KAIRO_INP_CPU=<n>      ralentit le processeur ×n (CDP), 1 par défaut ; 4 = un portable ordinaire
//   KAIRO_INP_RENDERS=1    compte aussi les composants React rendus par interaction (crochet des DevTools ;
//                          coûte du temps : ne pas lire les durées de cette passe-là)
//   KAIRO_INP_ONLY='a|b'   ne jouer que ces scénarios (nom exact, voir SCENARIOS)
//   KAIRO_SIM_URL, KAIRO_OWNER_EMAIL comme fluidite-clicks.mjs
//
// Par scénario, médiane des passes :
//   work    le geste le plus coûteux du scénario, lu dans la trace du moteur : temps de fil de la tâche de
//           l'événement + celui de l'image qui suit (gestionnaires, rendu React, style, mise en page, peinture) —
//           LA mesure de ce banc ; workP50 = le geste médian
//   busy    temps CPU total du fil principal pendant le scénario ; maxTask = sa plus longue tâche
//   inp     (indicatif, bruité en headless) la plus longue interaction (Event Timing, `interactionId`) : appui → image suivante, en ms
//   input   délai avant les gestionnaires (le fil principal était occupé)
//   proc    temps des gestionnaires
//   pres    du dernier gestionnaire à l'image peinte (rendu React synchrone, style, mise en page, peinture)
//   loaf    total des « long animation frames » (> 50 ms) pendant le scénario, et le script le plus coûteux
//   cls     décalages de mise en page cumulés
//   renders composants React rendus (fonctions appelées) pendant le scénario, si KAIRO_INP_RENDERS=1
import { chromium } from "playwright";
import { writeFileSync } from "node:fs";

const BASE = process.argv[2] ?? "http://localhost:3141";
const RUNS = Number(process.argv[3] ?? 3);
const LABEL = process.argv[4] ?? "";
const SIM = process.env.KAIRO_SIM_URL ?? "http://127.0.0.1:54502";
const OWNER = process.env.KAIRO_OWNER_EMAIL ?? "abensur.benjamin@gmail.com";
const CPU = Number(process.env.KAIRO_INP_CPU ?? 1);
const RENDERS = !!process.env.KAIRO_INP_RENDERS;
const ONLY = process.env.KAIRO_INP_ONLY?.split("|");

const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, bypassCSP: true });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message.slice(0, 200)));

// ── Sondes, posées avant le moindre script de la page ──────────────────────────────────────────────
await page.addInitScript(([renders]) => {
  const ev = (window.__inp = { events: [], loaf: [], cls: 0, renders: 0, byName: {} });
  try {
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) if (e.interactionId) ev.events.push({ id: e.interactionId, name: e.name, d: e.duration, input: e.processingStart - e.startTime, proc: e.processingEnd - e.processingStart, pres: e.startTime + e.duration - e.processingEnd });
    }).observe({ type: "event", durationThreshold: 16, buffered: false });
  } catch {}
  try {
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) {
        const top = [...(e.scripts ?? [])].sort((a, b) => b.duration - a.duration)[0];
        ev.loaf.push({ d: e.duration, block: e.blockingDuration, script: top ? `${top.invoker ?? ""} ${(top.sourceFunctionName ?? "")} ${(top.sourceURL ?? "").split("/").pop()}:${top.sourceCharPosition ?? ""} ${Math.round(top.duration)}ms` : "" });
      }
    }).observe({ type: "long-animation-frame", buffered: false });
  } catch {}
  try {
    new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) ev.cls += e.value; }).observe({ type: "layout-shift", buffered: false });
  } catch {}
  if (renders) {
    // Crochet des DevTools de React : React l'appelle à chaque validation, même en production. On compte les
    // composants dont la fonction a tourné (drapeau PerformedWork = 1) : c'est le coût de rendu d'un clic.
    // fonction, classe, forwardRef, memo simple ; pas `memo` à comparateur (14) : React marque aussi cette enveloppe,
    // la fonction qu'elle enveloppe (0) compterait deux fois.
    const FN = new Set([0, 1, 11, 15]);
    // Le nom est minifié en production : on lui accole le premier élément du DOM qu'il rend (« s<span.score> »).
    const hostOf = (f) => { for (let c = f.child, i = 0; c && i < 8; c = c.child, i++) if (c.tag === 5) return `${c.type}.${String(c.memoizedProps?.className ?? "").split(" ")[0]}`; return ""; };
    const nameOf = (f) => { const t = f.type?.type ?? f.type?.render ?? f.type; return `${t?.displayName ?? t?.name ?? "?"}<${hostOf(f)}>`; };
    window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
      supportsFiber: true, renderers: new Map(), inject(r) { const id = this.renderers.size + 1; this.renderers.set(id, r); return id; },
      onScheduleFiberRoot() {}, onCommitFiberUnmount() {}, onPostCommitFiberRoot() {}, checkDCE() {},
      onCommitFiberRoot(_id, root) {
        const stack = [root.current];
        while (stack.length) {
          const f = stack.pop();
          if (FN.has(f.tag) && (f.flags & 1)) {
            // Rendu dans CETTE validation : monté (pas d'alternate) ou relu (props ou état changés).
            if (!f.alternate || f.memoizedProps !== f.alternate.memoizedProps || f.memoizedState !== f.alternate.memoizedState) {
              ev.renders++;
              const n = nameOf(f);
              ev.byName[n] = (ev.byName[n] ?? 0) + 1;
            }
          }
          if (f.sibling) stack.push(f.sibling);
          // Sous-arbre sauté par React (mémo, rien de changé dessous) : l'enfant est le MÊME objet qu'à la validation
          // précédente, ses drapeaux sont ceux d'alors. On n'y descend pas (même règle que les DevTools de React).
          if (f.child && !(f.alternate && f.child === f.alternate.child)) stack.push(f.child);
        }
      },
    };
  }
}, [RENDERS]);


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

const settled = () => page.waitForFunction(() => !document.querySelector(".main .sk-page, .main .sk"), null, { timeout: 15000 }).catch(() => {});
async function open(path) {
  await page.goto(`${BASE}${path}`, { waitUntil: "load" });
  await settled();
  await page.waitForTimeout(600);
}
const reset = () => page.evaluate(() => { const e = window.__inp; e.events = []; e.loaf = []; e.cls = 0; e.renders = 0; e.byName = {}; });
const collect = () => page.evaluate(() => {
  const e = window.__inp;
  const byId = new Map();
  for (const x of e.events) if (!byId.has(x.id) || byId.get(x.id).d < x.d) byId.set(x.id, x);
  const worst = [...byId.values()].sort((a, b) => b.d - a.d)[0];
  const loaf = e.loaf.reduce((s, x) => s + x.d, 0);
  const topLoaf = [...e.loaf].sort((a, b) => b.d - a.d)[0];
  const topNames = Object.entries(e.byName).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([n, c]) => `${n}×${c}`).join(" ");
  return { inp: worst ? Math.round(worst.d) : 0, kind: worst?.name ?? "", input: worst ? Math.round(worst.input) : 0, proc: worst ? Math.round(worst.proc) : 0, pres: worst ? Math.round(worst.pres) : 0, n: byId.size, loaf: Math.round(loaf), loafTop: topLoaf?.script ?? "", cls: Number(e.cls.toFixed(4)), renders: e.renders, topNames };
});


// ── La trace du moteur : le vrai coût de chaque geste ──────────────────────────────────────────────
// Par événement d'interaction (EventDispatch pointerdown, click, keydown, input, drop…), on prend la tâche du fil
// principal qui le contient, plus la première tâche d'image qui suit (style, mise en page, peinture), en TEMPS DE FIL
// (tdur) : ce que coûte le geste au processeur, sans le bruit de livraison du headless ni la charge des autres sessions.
const GESTURES = new Set(["pointerdown", "pointerup", "click", "keydown", "keypress", "keyup", "input", "beforeinput", "drop", "dragstart", "dragend", "change"]);
const CATS = ["devtools.timeline", "disabled-by-default-devtools.timeline", "toplevel", "v8.execute"];
function gestureCost(buf) {
  const ev = JSON.parse(buf.toString()).traceEvents;
  const mains = ev.filter((e) => e.ph === "M" && e.name === "thread_name" && e.args?.name === "CrRendererMain");
  // Le fil du rendu de la page : celui qui a le plus d'EventDispatch.
  const key = (e) => `${e.pid}:${e.tid}`;
  const count = new Map();
  for (const e of ev) if (e.name === "EventDispatch") count.set(key(e), (count.get(key(e)) ?? 0) + 1);
  const main = [...mains].sort((a, b) => (count.get(key(b)) ?? 0) - (count.get(key(a)) ?? 0))[0];
  if (!main) return { gestures: [], busy: 0 };
  const on = ev.filter((e) => e.pid === main.pid && e.tid === main.tid && e.ph === "X");
  const tasks = on.filter((e) => e.name === "ThreadControllerImpl::RunTask").sort((a, b) => a.ts - b.ts);
  const inside = (t, e) => e.ts >= t.ts && e.ts <= t.ts + t.dur;
  const frameMarks = on.filter((e) => e.name === "UpdateLayoutTree" || e.name === "Layout" || e.name === "PrePaint" || e.name === "Paint");
  const cpu = (t) => (t.tdur ?? t.dur) / 1000;
  const seen = new Set();
  const gestures = [];
  for (const d of on.filter((e) => e.name === "EventDispatch" && GESTURES.has(e.args?.data?.type))) {
    const i = tasks.findIndex((t) => inside(t, d));
    if (i < 0 || seen.has(i)) continue;
    seen.add(i);
    let ms = cpu(tasks[i]);
    // La première image après le geste (si elle n'est pas déjà dans la même tâche).
    const hasFrame = (t) => frameMarks.some((f) => inside(t, f));
    if (!hasFrame(tasks[i])) {
      const j = tasks.findIndex((t, k) => k > i && hasFrame(t));
      if (j > 0 && !seen.has(j) && tasks[j].ts - (tasks[i].ts + tasks[i].dur) < 200000) { ms += cpu(tasks[j]); seen.add(j); }
    }
    gestures.push({ type: d.args.data.type, ms });
  }
  const busy = tasks.reduce((s, t) => s + cpu(t), 0);
  const maxTask = tasks.reduce((m, t) => Math.max(m, cpu(t)), 0);
  return { gestures, busy, maxTask };
}

/**
 * Un scénario : `setup` amène l'écran (hors mesure), `act` joue les interactions mesurées.
 * Le chiffre retenu (`work`) est le calcul du fil principal pour le geste le plus lourd du scénario.
 */
const SCENARIOS = [];
const scenario = (name, setup, act) => SCENARIOS.push({ name, setup, act });

// Les scénarios sont déclarés dans interactions-scenarios.mjs (une liste par écran).
const { declare } = await import("./interactions-scenarios.mjs");
declare({ scenario, page, open });

if (CPU > 1) await (await ctx.newCDPSession(page)).send("Emulation.setCPUThrottlingRate", { rate: CPU });
const rows = [];
for (let run = 0; run < RUNS; run++) {
  for (const s of SCENARIOS) {
    if (ONLY && !ONLY.includes(s.name)) continue;
    try {
      await s.setup();
      await reset();
      await browser.startTracing(page, { categories: CATS });
      await s.act();
      await page.waitForTimeout(400);
      const g = gestureCost(await browser.stopTracing());
      const ms = g.gestures.map((x) => x.ms).sort((a, b) => b - a);
      const top = [...g.gestures].sort((a, b) => b.ms - a.ms)[0];
      rows.push({ run, name: s.name, work: ms.length ? Math.round(ms[0]) : 0, workP50: ms.length ? Math.round(ms[Math.floor(ms.length / 2)]) : 0, workKind: top?.type ?? "", gestures: ms.length, busy: Math.round(g.busy), maxTask: Math.round(g.maxTask), ...(await collect()) });
    } catch (e) {
      rows.push({ run, name: s.name, error: String(e.message ?? e).slice(0, 160) });
      console.error(`échec : ${s.name} — ${String(e.message ?? e).slice(0, 200)}`);
    }
  }
}
await browser.close();

const med = (a) => { const s = a.filter((x) => typeof x === "number").sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };
const names = [...new Set(rows.map((r) => r.name))];
const summary = names.map((n) => {
  const g = rows.filter((r) => r.name === n && !r.error);
  const worst = [...g].sort((a, b) => b.inp - a.inp)[0];
  return { scenario: n, work: med(g.map((r) => r.work)), workP50: med(g.map((r) => r.workP50)), workKind: [...g].sort((a, b) => b.work - a.work)[0]?.workKind ?? "", busy: med(g.map((r) => r.busy)), maxTask: med(g.map((r) => r.maxTask)), inp: med(g.map((r) => r.inp)), input: med(g.map((r) => r.input)), proc: med(g.map((r) => r.proc)), pres: med(g.map((r) => r.pres)), loaf: med(g.map((r) => r.loaf)), cls: med(g.map((r) => r.cls)), ...(RENDERS ? { renders: med(g.map((r) => r.renders)), top: worst?.topNames ?? "" } : {}), kind: worst?.kind ?? "", loafTop: (worst?.loafTop ?? "").slice(0, 70), ok: `${g.length}/${rows.filter((r) => r.name === n).length}` };
});
console.table(summary);
if (errors.length) console.error("erreurs de page :", [...new Set(errors)].slice(0, 8));
const out = `${process.env.KAIRO_INP_OUT ?? "."}/interactions${LABEL ? "-" + LABEL : ""}.json`;
writeFileSync(out, JSON.stringify({ base: BASE, runs: RUNS, cpu: CPU, renders: RENDERS, label: LABEL, at: new Date().toISOString(), summary, rows, errors }, null, 1));
console.log("→", out);
