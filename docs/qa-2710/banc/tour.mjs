// Tournée des écrans de l'app (compte de Ben, lecture seule) : chaque écran par la sidebar (navigation
// client) puis rechargé ; temps, console, réseau, a11y (axe), débordement à 390, texte anglais, captures.
// node tour.mjs <label> [--w 1440|390] [--net fast3g] [--only /inbox,/cv]
import { chromium } from "playwright";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { sessionCookies, revoke } from "./session.mjs";

const args = process.argv.slice(2);
const label = args[0] ?? "tour";
const opt = (k, d) => {
  const i = args.indexOf(`--${k}`);
  return i < 0 ? d : args[i + 1] ?? true;
};
const W = Number(opt("w", 1440));
const NET = opt("net", "none");
const ONLY = opt("only", "");
const OUT = `out/${label}`;
mkdirSync(OUT, { recursive: true });
const AXE = readFileSync("node_modules/axe-core/axe.min.js", "utf8");
const BASE = "https://app.kairocareer.app";

const SCREENS = [
  ["/", "Aujourd'hui"],
  ["/inbox", "Inbox"],
  ["/pipeline", "Pipeline"],
  ["/entreprises", "Entreprises"],
  ["/echeances", "Échéances"],
  ["/entretiens", "Entretiens"],
  ["/entrainement", "Entraînement"],
  ["/leviers", "Leviers"],
  ["/cv", "Mon CV"],
  ["/reseau", "Réseau"],
  ["/reseau/chemins", "Chemins"],
  ["/capture", "Capture"],
  ["/courrier", "Courrier"],
  ["/aide/extension", "Aide"],
  ["/reglages", "Réglages"],
].filter(([p]) => !ONLY || ONLY.split(",").includes(p));

const mobile = W <= 500;
const browser = await chromium.launch({ headless: true, channel: "chrome", args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] });
const context = await browser.newContext({
  viewport: mobile ? { width: W, height: 844 } : { width: W, height: 900 },
  deviceScaleFactor: mobile ? 3 : 1,
  isMobile: mobile,
  hasTouch: mobile,
  locale: "fr-FR",
  timezoneId: "Europe/Zurich",
});
const session = await sessionCookies();
await context.addCookies(session.cookies);

// Garde-fou lecture seule : toute écriture directe du navigateur vers Supabase est coupée, et les
// adresses qui écrivent ou déconnectent ne sont jamais demandées.
const writes = [];
await context.route(/supabase\.co\/rest\/v1\//, (route) => {
  const r = route.request();
  if (r.method() !== "GET" && !/\/rpc\//.test(r.url())) {
    writes.push({ blocked: true, method: r.method(), url: r.url().slice(0, 140) });
    return route.abort();
  }
  return route.continue();
});
await context.route(/\/auth\/signout|\/api\/scan|\/api\/mail\/google\/start/, (route) => {
  writes.push({ blocked: true, method: route.request().method(), url: route.request().url() });
  return route.abort();
});

const page = await context.newPage();
if (NET === "fast3g") {
  const cdp = await context.newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 562.5, downloadThroughput: (1.6 * 1024 * 1024) / 8 * 0.9, uploadThroughput: (750 * 1024) / 8 * 0.9 });
}
let current = "";
const problems = [];
page.on("console", (m) => {
  if (m.type() === "error" || m.type() === "warning") problems.push({ screen: current, kind: `console.${m.type()}`, text: m.text().slice(0, 400) });
});
page.on("pageerror", (e) => problems.push({ screen: current, kind: "pageerror", text: String(e).slice(0, 400) }));
page.on("response", (r) => {
  if (r.status() >= 400) problems.push({ screen: current, kind: `http ${r.status()}`, text: `${r.request().method()} ${r.url().slice(0, 160)}` });
});
page.on("requestfailed", (r) => {
  const f = r.failure()?.errorText ?? "";
  if (/ERR_ABORTED/.test(f) && /_rsc=|\/_next\//.test(r.url())) return; // préchargements annulés : bénins
  problems.push({ screen: current, kind: "failed", text: `${r.method()} ${r.url().slice(0, 160)} ${f}` });
});
page.on("request", (r) => {
  if (r.method() === "POST" && r.url().startsWith(BASE)) {
    const action = r.headers()["next-action"];
    writes.push({ screen: current, method: "POST", url: r.url().replace(BASE, ""), action: action ? action.slice(0, 12) : null });
  }
});

async function settle(timeout = 30_000) {
  await page.waitForLoadState("networkidle", { timeout }).catch(() => {});
}

async function inspect(path) {
  return page.evaluate(
    ({ AXE }) => {
      const overflow = document.documentElement.scrollWidth - window.innerWidth;
      // éléments qui dépassent à droite (sans compter ceux d'un conteneur qui défile)
      const wide = [];
      for (const el of document.querySelectorAll("body *")) {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.right > window.innerWidth + 1) {
          let p = el.parentElement;
          let scroller = false;
          while (p) {
            const s = getComputedStyle(p);
            if (/(auto|scroll|hidden)/.test(s.overflowX) && p.scrollWidth > p.clientWidth) { scroller = true; break; }
            p = p.parentElement;
          }
          if (!scroller) wide.push(`${el.tagName.toLowerCase()}.${String(el.className).slice(0, 40)} → ${Math.round(r.right)}`);
        }
        if (wide.length > 8) break;
      }
      // petits textes (< 11 px) visibles
      const small = new Set();
      for (const el of document.querySelectorAll("body *")) {
        if (!el.childNodes.length || ![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
        const s = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        if (r.width && r.height && s.visibility !== "hidden" && parseFloat(s.fontSize) < 11) small.add(`${parseFloat(s.fontSize)}px « ${el.textContent.trim().slice(0, 30)} »`);
        if (small.size > 6) break;
      }
      const text = document.body.innerText;
      const h1 = [...document.querySelectorAll("h1")].map((h) => h.textContent.trim()).join(" | ");
      return { overflow, wide, small: [...small], h1, text, title: document.title, AXE: !!AXE };
    },
    { AXE: null },
  );
}

async function axe() {
  await page.addScriptTag({ content: AXE }).catch(() => {});
  return page.evaluate(async () => {
    // eslint-disable-next-line no-undef
    const r = await axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21aa", "best-practice"] }, resultTypes: ["violations"] });
    return r.violations.map((v) => ({ id: v.id, impact: v.impact, n: v.nodes.length, sample: v.nodes.slice(0, 3).map((n) => `${n.target.join(" ")} :: ${(n.failureSummary || "").split("\n").slice(1, 2).join(" ").slice(0, 160)}`) }));
  }).catch((e) => [{ id: "axe-failed", impact: "?", n: 0, sample: [String(e).slice(0, 200)] }]);
}

const ENGLISH = /\b(Loading|Error|Submit|Cancel|Save|Search|No results|Something went wrong|Settings|Close|Delete|Edit|Retry|Back|Next|Previous|Sign in|Sign out|Log in|Log out|Untitled|undefined|null|NaN|Invalid Date|\[object Object\])\b/g;

const results = [];
// 1) Premier chargement complet : Aujourd'hui
current = "/ (chargement complet)";
let t = Date.now();
await page.goto(`${BASE}/`, { waitUntil: "domcontentloaded", timeout: 120_000 });
const firstDoc = Date.now() - t;
await page.locator("h1").first().waitFor({ state: "visible", timeout: 60_000 }).catch(() => {});
const firstH1 = Date.now() - t;
await settle();
results.push({ screen: "/", mode: "complet", doc: firstDoc, h1: firstH1, idle: Date.now() - t });
console.log(`/ complet : document ${firstDoc} ms, h1 ${firstH1} ms, calme ${Date.now() - t} ms`);

for (const [path, name] of SCREENS) {
  current = path;
  // a) navigation par la sidebar (ou URL si la sidebar est repliée à 390)
  const before = await page.locator("h1").first().textContent().catch(() => "");
  t = Date.now();
  let how = "sidebar";
  const link = page.locator(`aside a[href="${path}"]`).first();
  if (path !== "/" && (await link.isVisible().catch(() => false))) {
    await link.click();
  } else {
    how = "url";
    await page.goto(`${BASE}${path}`, { waitUntil: "domcontentloaded", timeout: 120_000 });
  }
  await page.waitForURL((u) => u.pathname === path, { timeout: 60_000 }).catch(() => {});
  const urlMs = Date.now() - t;
  await page
    .waitForFunction((b) => { const h = document.querySelector("h1"); return h && h.offsetParent !== null && (h.textContent.trim() !== b || location.pathname === "/"); }, before, { timeout: 60_000 })
    .catch(() => {});
  const h1Ms = Date.now() - t;
  await settle();
  const idleMs = Date.now() - t;
  const nav = { screen: path, mode: how, url: urlMs, h1: h1Ms, idle: idleMs };

  // b) rechargement complet
  t = Date.now();
  await page.reload({ waitUntil: "domcontentloaded", timeout: 120_000 });
  const docMs = Date.now() - t;
  await page.locator("h1").first().waitFor({ state: "visible", timeout: 60_000 }).catch(() => {});
  const rh1 = Date.now() - t;
  await settle();
  const ridle = Date.now() - t;
  const perf = await page.evaluate(() => {
    const n = performance.getEntriesByType("navigation")[0];
    return { ttfb: Math.round(n.responseStart), responseEnd: Math.round(n.responseEnd), size: Math.round(n.decodedBodySize / 1024), fcp: Math.round(performance.getEntriesByName("first-contentful-paint")[0]?.startTime ?? 0) };
  });
  const info = await inspect(path);
  const violations = await axe();
  const focus = await page.evaluate(async () => {
    document.activeElement?.blur?.();
    return null;
  });
  const focusRes = [];
  for (let k = 0; k < 6; k++) {
    await page.keyboard.press("Tab");
    focusRes.push(await page.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body) return "body";
      const s = getComputedStyle(el);
      const ring = (s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0) || /rgb|#/.test(s.boxShadow) && s.boxShadow !== "none";
      return `${el.tagName.toLowerCase()}${ring ? "" : "(SANS CONTOUR)"}:${(el.getAttribute("aria-label") || el.textContent || "").trim().slice(0, 18)}`;
    }));
  }
  void focus;
  const english = [...new Set((info.text.match(ENGLISH) || []))];
  await page.screenshot({ path: `${OUT}/${path === "/" ? "aujourdhui" : path.slice(1).replace(/\//g, "_")}.png`, fullPage: false });
  writeFileSync(`${OUT}/${path === "/" ? "aujourdhui" : path.slice(1).replace(/\//g, "_")}.txt`, info.text);
  const row = { ...nav, reload: { doc: docMs, h1: rh1, idle: ridle, ...perf }, h1text: info.h1, title: info.title, overflow: info.overflow, wide: info.wide, small: info.small, english, violations, focus: focusRes };
  results.push(row);
  console.log(
    `${path.padEnd(16)} nav(${how}) url ${urlMs} · h1 ${h1Ms} · calme ${idleMs} | recharge doc ${docMs} (ttfb ${perf.ttfb}, fin ${perf.responseEnd}, ${perf.size} Ko) · h1 ${rh1} · calme ${ridle} | « ${info.h1.slice(0, 40)} » débord ${info.overflow} · axe ${violations.map((v) => `${v.id}×${v.n}`).join(",") || "0"}${english.length ? " · EN " + english.join("/") : ""}${info.small.length ? " · PETIT " + info.small.slice(0, 2).join(" ") : ""}${info.wide.length ? " · DÉBORDE " + info.wide.slice(0, 2).join(" ") : ""}${focusRes.some((f) => /SANS CONTOUR/.test(f)) ? " · FOCUS " + focusRes.filter((f) => /SANS/.test(f)).slice(0, 2).join(" ") : ""}`,
  );
}

writeFileSync(`${OUT}/results.json`, JSON.stringify({ label, W, NET, results, problems, writes }, null, 2));
console.log("\nProblèmes :");
const seen = new Set();
for (const p of problems) {
  const k = `${p.screen}|${p.kind}|${p.text.slice(0, 120)}`;
  if (seen.has(k)) continue;
  seen.add(k);
  console.log(`  ${p.screen} · ${p.kind} · ${p.text}`);
}
console.log("\nÉcritures vues (POST app = actions serveur, bloquées = coupées) :");
for (const w of writes) console.log(" ", JSON.stringify(w));
await context.close();
await browser.close();
console.log("session fermée :", await revoke(session.accessToken));
