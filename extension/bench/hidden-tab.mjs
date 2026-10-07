/**
 * Essai « onglet caché » (spec § 5.1, leçon du 05/10 ; Q11) — en CDP BRUT, sans Playwright :
 * Playwright émule le focus et la visibilité de toutes ses pages, ce qui masquerait le cas.
 *
 *   node bench/hidden-tab.mjs            # écrit le résultat sur la sortie (JSON)
 *
 * Deux onglets dans la même fenêtre d'un Chromium sans tête ; le formulaire (fixture React,
 * vraie bibliothèque react-select) est dans celui de l'ARRIÈRE-PLAN. On y charge les pilotes
 * dans un monde isolé, comme un script d'extension, et on écrit : texte, liste, liste
 * distante, téléphone à indicatif, fichier. On relève aussi si `requestAnimationFrame` tourne.
 */
import { chromium } from "@playwright/test";
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.join(root, "dist-test");
if (!fs.existsSync(path.join(out, "kit.js"))) throw new Error("dist-test/ absent : lance d'abord `npx playwright test --project=page` (il construit les modules).");

const server = http.createServer((req, res) => {
  const name = new URL(req.url, "http://x").pathname.slice(1) || "react-form.html";
  const file = [path.join(root, "tests/fixtures", name), path.join(out, name)].find((f) => fs.existsSync(f));
  if (!file) return res.writeHead(404).end();
  res.writeHead(200, { "content-type": file.endsWith(".js") ? "text/javascript" : "text/html; charset=utf-8" }).end(fs.readFileSync(file));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const origin = `http://127.0.0.1:${server.address().port}`;

const profile = fs.mkdtempSync(path.join(os.tmpdir(), "kairo-hidden-"));
const chrome = spawn(chromium.executablePath(), ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run", "about:blank"], { stdio: "ignore" });
const portFile = path.join(profile, "DevToolsActivePort");
for (let i = 0; i < 100 && !fs.existsSync(portFile); i += 1) await new Promise((r) => setTimeout(r, 100));
const [port, wsPath] = fs.readFileSync(portFile, "utf8").trim().split("\n");
const ws = new WebSocket(`ws://127.0.0.1:${port}${wsPath}`);
await new Promise((r) => ws.addEventListener("open", r));
let seq = 0;
const waiting = new Map();
ws.addEventListener("message", (e) => {
  const m = JSON.parse(e.data);
  if (m.id && waiting.has(m.id)) {
    const { resolve, reject } = waiting.get(m.id);
    waiting.delete(m.id);
    m.error ? reject(new Error(m.error.message)) : resolve(m.result);
  }
});
const send = (method, params = {}, sessionId) =>
  new Promise((resolve, reject) => {
    const id = ++seq;
    waiting.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
  });

async function open(url, background = false) {
  const { targetId } = await send("Target.createTarget", { url, background });
  const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
  await send("Page.enable", {}, sessionId);
  await send("Runtime.enable", {}, sessionId);
  return { targetId, sessionId };
}
const evaluate = async (session, expression, contextId) => {
  const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, ...(contextId ? { contextId } : {}) }, session);
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
};

/** Écrit les cinq familles de contrôles dans l'onglet (monde isolé) et rend ce que React en sait. */
async function probe(form) {
  const r = {};
  r.visibility = await evaluate(form.sessionId, "document.visibilityState");
  r.hasFocus = await evaluate(form.sessionId, "document.hasFocus()");
  r.rafRuns = await evaluate(form.sessionId, "new Promise((r) => { let ran = false; requestAnimationFrame(() => { ran = true; }); setTimeout(() => r(ran), 700); })");
  const { frameTree } = await send("Page.getFrameTree", {}, form.sessionId);
  const { executionContextId } = await send("Page.createIsolatedWorld", { frameId: frameTree.frame.id, worldName: "kairo-copilot" }, form.sessionId);
  await evaluate(form.sessionId, fs.readFileSync(path.join(out, "kit.js"), "utf8"), executionContextId);
  const write = (selector, value, hints = {}) => evaluate(form.sessionId, `__kairo.write(${JSON.stringify(selector)}, ${JSON.stringify(value)}, ${JSON.stringify(hints)})`, executionContextId);
  r.writes = {
    text: (await write("#first_name", "Ada")).status,
    react_select: (await write("#question_state", "Kansas")).status,
    combobox_remote: (await write("#candidate-location", "Lausanne", { countryNames: ["Switzerland"] })).status,
    phone_intl: (await write("#phone", "+33 7 69 95 30 33")).status,
    file: (await write(".file-upload", "ada-martin-cv.pdf", { fileSpec: { name: "ada-martin-cv.pdf", type: "application/pdf", text: "%PDF-1.4" } })).status,
  };
  // Ce que REACT sait du formulaire, toujours à l'arrière-plan.
  const state = await evaluate(form.sessionId, "JSON.parse(JSON.stringify(window.__state ?? null))");
  r.reactKnows = state && {
    first_name: state.first_name, question_state: state.question_state?.label, city: state["candidate-location"]?.label,
    country: state.country?.label, phone: state.phone, resume: state.resume?.name,
  };
  r.stillHidden = await evaluate(form.sessionId, "document.visibilityState");
  return r;
}

const result = {};
try {
  // 1. Formulaire hydraté au premier plan, PUIS passé à l'arrière-plan (Ben est sur un autre onglet du lot).
  const shown = await open(`${origin}/react-form.html`);
  await new Promise((r) => setTimeout(r, 1500));
  const front = await open("about:blank");
  await send("Target.activateTarget", { targetId: front.targetId });
  await new Promise((r) => setTimeout(r, 800));
  result.hydrated_then_hidden = await probe(shown);

  // 2. Onglet ouvert DIRECTEMENT à l'arrière-plan, jamais affiché (ouverture d'un lot).
  const never = await open(`${origin}/react-form.html`, true);
  await new Promise((r) => setTimeout(r, 2500));
  result.never_shown = await probe(never);
} finally {
  ws.close();
  chrome.kill();
  server.close();
  fs.rmSync(profile, { recursive: true, force: true });
}
console.log(JSON.stringify(result, null, 2));
