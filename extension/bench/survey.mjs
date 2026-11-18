#!/usr/bin/env node
/**
 * Relevés du banc des 30 vrais formulaires (docs/COPILOT-BENCH.md) : pour chaque annonce de
 * `scraper/bench/forms.json`, ouvre le formulaire public VIDE, y pose le script de page de
 * l'extension (monde isolé, comme chez la personne) et écrit le relevé qu'un remplissage
 * déposerait chez Kairo : `scraper/bench/forms/<board>-<id>/survey.json`. Structure seulement
 * (libellés, natures, options, requis) : aucune valeur, rien d'une vraie personne.
 *
 *   node bench/survey.mjs                 les annonces sans relevé
 *   node bench/survey.mjs --force         toutes
 *   node bench/survey.mjs --only <board>/<id>
 *   node bench/survey.mjs --witness <nom>  hors ligne, sur un témoin du banc : affiche le relevé
 *
 * Mêmes garde-fous que `record.mjs` (et le même registre `.loads.log`) : rien n'est saisi,
 * aucun bouton cliqué, toute requête autre que GET coupée, captcha et mesure d'audience coupés
 * (`blocked.json`), robots.txt respecté, 3 s entre deux chargements, 40 par 24 h.
 */
import { chromium } from "@playwright/test";
import { build } from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
const BENCH = path.resolve(ROOT, "../scraper/bench");
const LEDGER = path.join(HERE, ".loads.log");
const PACE_MS = 3000;
const DAILY_CAP = 40;

const BLOCKED = JSON.parse(fs.readFileSync(path.join(HERE, "blocked.json"), "utf8")).patterns.map((source) => new RegExp(source, "i"));
const isBlocked = (url) => {
  try {
    const u = new URL(url);
    return BLOCKED.some((re) => re.test(u.hostname + u.pathname));
  } catch {
    return false;
  }
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const log = (...args) => console.log("[survey]", ...args);

/** L'adresse du formulaire : celle du manifeste (hébergé ailleurs, Europe), sinon l'adresse embarquée. */
const formUrl = (form) => form.form_url ?? `https://job-boards.greenhouse.io/embed/job_app?for=${form.board}&token=${form.id}`;

/** La page n'est pas interdite aux robots par le robots.txt de son hôte (`User-agent: *`). */
async function allowed(url) {
  const u = new URL(url);
  let text = "";
  try {
    const res = await fetch(`${u.origin}/robots.txt`, { headers: { "User-Agent": "kairo-bench" } });
    if (res.ok) text = await res.text();
  } catch {
    return true;
  }
  const rules = [];
  let applies = false;
  let previous = "";
  for (const raw of text.split("\n")) {
    const m = raw.replace(/#.*/, "").trim().match(/^(user-agent|allow|disallow)\s*:\s*(.*)$/i);
    if (!m) continue;
    const field = m[1].toLowerCase();
    if (field === "user-agent") applies = (previous === "user-agent" && applies) || m[2].trim() === "*";
    else if (applies && m[2].trim()) rules.push({ allow: field === "allow", path: m[2].trim() });
    previous = field;
  }
  const target = u.pathname + u.search;
  const matches = (pattern) => {
    const anchored = pattern.endsWith("$");
    const body = (anchored ? pattern.slice(0, -1) : pattern).split("*").map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(".*");
    return new RegExp(`^${body}${anchored ? "$" : ""}`).test(target);
  };
  const best = rules.filter((rule) => matches(rule.path)).sort((a, b) => b.path.length - a.path.length || Number(b.allow) - Number(a.allow))[0];
  return !best || best.allow;
}

/** Rythme humain : attend 3 s depuis le dernier chargement, refuse le 41e de la journée. */
async function pace(url) {
  const lines = fs.existsSync(LEDGER) ? fs.readFileSync(LEDGER, "utf8").split("\n").filter(Boolean) : [];
  const times = lines.map((line) => Date.parse(line.split(" ")[0])).filter(Number.isFinite);
  const day = times.filter((t) => Date.now() - t < 24 * 3600e3);
  if (day.length >= DAILY_CAP) throw new Error(`${DAILY_CAP} chargements de page en 24 h : on s'arrête là (${LEDGER})`);
  const wait = times.length ? PACE_MS - (Date.now() - Math.max(...times)) : 0;
  if (wait > 0) await sleep(wait);
  fs.appendFileSync(LEDGER, `${new Date().toISOString()} ${url}\n`);
  log(`chargement ${day.length + 1}/${DAILY_CAP} : ${url}`);
}

/** Le script de page du banc, en un seul fichier (jamais écrit sur disque). */
async function bundle() {
  const out = await build({
    entryPoints: [path.join(HERE, "survey.kit.ts")],
    bundle: true,
    format: "iife",
    target: "chrome116",
    logLevel: "warning",
    write: false,
    alias: { "@kairo/lib": path.resolve(ROOT, "../app/src/lib") },
    define: { "process.env.NODE_ENV": '"production"' },
  });
  return out.outputFiles[0].text;
}

/** Le relevé de la page ouverte, pris dans un monde isolé (les conditions d'un script d'extension). */
async function surveyOf(page, code) {
  await page.waitForSelector("form input:not([type=hidden])", { state: "attached", timeout: 30000 });
  await page.waitForLoadState("load");
  await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
  const cdp = await page.context().newCDPSession(page);
  const { frameTree } = await cdp.send("Page.getFrameTree");
  const { executionContextId } = await cdp.send("Page.createIsolatedWorld", { frameId: frameTree.frame.id, worldName: "kairo-copilot" });
  await cdp.send("Runtime.evaluate", { expression: code, contextId: executionContextId });
  const res = await cdp.send("Runtime.evaluate", { expression: "__kairoBench.survey()", contextId: executionContextId, awaitPromise: true, returnByValue: true });
  if (res.exceptionDetails) throw new Error(res.exceptionDetails.exception?.description ?? res.exceptionDetails.text);
  return res.result.value;
}

/** Rien ne doit rester saisi après le relevé (la sonde d'hydratation ouvre une liste, sans rien choisir). */
function leftovers() {
  const out = [];
  for (const el of document.querySelectorAll("form input, form textarea")) {
    const type = (el.getAttribute("type") || "text").toLowerCase();
    if (["hidden", "submit", "button", "file"].includes(type)) continue;
    if (type === "checkbox" || type === "radio") {
      if (el.checked && !el.defaultChecked) out.push(`${el.name || el.id} coché`);
    } else if (el.value && el.value !== el.defaultValue) out.push(`${el.name || el.id} saisi`);
  }
  for (const el of document.querySelectorAll(".select__single-value, .select__multi-value")) out.push(`liste : « ${el.innerText.trim()} »`);
  return out;
}

async function recordOne(browser, code, form) {
  const url = formUrl(form);
  if (!(await allowed(url))) throw new Error(`le robots.txt de ${new URL(url).hostname} interdit ce chemin`);
  const context = await browser.newContext({ locale: "en-US", viewport: { width: 1280, height: 900 }, serviceWorkers: "block" });
  const cut = [];
  await context.route(/^https?:\/\//, (route) => {
    const request = route.request();
    if (isBlocked(request.url())) return route.abort("blockedbyclient");
    if (!["GET", "HEAD", "OPTIONS"].includes(request.method())) {
      cut.push(`${request.method()} ${new URL(request.url()).hostname}`);
      return route.abort("blockedbyclient"); // rien ne s'envoie depuis le banc
    }
    return route.continue();
  });
  try {
    const page = await context.newPage();
    await pace(url);
    const response = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 45000 });
    if (!response || response.status() >= 400) throw new Error(`réponse ${response ? response.status() : "absente"}`);
    const read = await surveyOf(page, code);
    const finalUrl = page.url().split("#")[0];
    if (!read.survey) throw new Error(`pas de relevé (étape ${read.stage ?? "non reconnue"}, prêt : ${read.ready}, adresse finale ${finalUrl})`);
    if (read.jobRef !== `${form.board}/${form.id}`) throw new Error(`la page est celle de ${read.jobRef}, pas de ${form.board}/${form.id}`);
    const left = await page.evaluate(leftovers);
    if (left.length) throw new Error(`le formulaire n'est pas resté vide : ${left.join(" ; ")}`);
    return { survey: read.survey, finalUrl, cut };
  } finally {
    await context.close();
  }
}

async function witness(name, code) {
  const { replay } = await import("./replay.ts");
  const browser = await chromium.launch({ args: ["--host-resolver-rules=MAP * ~NOTFOUND"] }); // rien ne sort
  try {
    const context = await browser.newContext({ locale: "en-US", viewport: { width: 1280, height: 900 }, serviceWorkers: "block" });
    const live = await replay(context, name);
    const page = await context.newPage();
    await page.goto(live.url, { waitUntil: "domcontentloaded" });
    console.log(JSON.stringify(await surveyOf(page, code), null, 1));
  } finally {
    await browser.close();
  }
}

async function main() {
  const args = process.argv.slice(2);
  const value = (flag) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : null);
  const code = await bundle();
  if (value("--witness")) return witness(value("--witness"), code);
  const only = value("--only");
  const forms = JSON.parse(fs.readFileSync(path.join(BENCH, "forms.json"), "utf8")).forms.filter((f) => !only || `${f.board}/${f.id}` === only);
  const browser = await chromium.launch({ headless: true });
  const failed = [];
  try {
    for (const form of forms) {
      const dir = path.join(BENCH, "forms", `${form.board}-${form.id}`);
      const file = path.join(dir, "survey.json");
      if (fs.existsSync(file) && !args.includes("--force")) continue;
      try {
        const { survey, finalUrl, cut } = await recordOne(browser, code, form);
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(file, JSON.stringify(survey, null, 1) + "\n");
        const shown = survey.questions.filter((q) => q.visible);
        log(`  ${form.board}/${form.id} : ${shown.length} questions visibles (${shown.filter((q) => q.required).length} requises)${finalUrl !== formUrl(form) ? `, adresse finale ${finalUrl}` : ""}${cut.length ? `, coupé : ${[...new Set(cut)].join(", ")}` : ""}`);
      } catch (error) {
        failed.push(`${form.board}/${form.id} — ${error.message.split("\n")[0]}`);
        log(`  ${form.board}/${form.id} : ÉCHEC — ${error.message.split("\n")[0]}`);
      }
    }
  } finally {
    await browser.close();
  }
  if (failed.length) {
    console.error(`[survey] ${failed.length} formulaire(s) sans relevé :\n  ${failed.join("\n  ")}`);
    process.exit(1);
  }
}

main().catch((error) => {
  console.error(`[survey] ${error.message}`);
  process.exit(1);
});
