/**
 * Aperçu des vues dans un navigateur, sans hôte MCP : écrit une page « hôte » par vue et par thème
 * (iframe `sandbox="allow-scripts"` + `srcdoc`, comme un hôte de bureau) qui parle le protocole
 * MCP Apps et sert les sorties RÉELLES des outils sur les fixtures de test (aucune donnée de compte).
 *
 *   npx tsx src/apps/preview.mts [dossier]      → ouvre <dossier>/<vue>-<thème>.html
 *
 * Sert aussi aux captures de docs/apps/ (voir docs/apps.md).
 */
import { mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { envelope, testEngine } from "../testing/context.js";
import echeances from "./generated/echeances.js";
import offre from "./generated/offre.js";
import offres from "./generated/offres.js";
import pipeline from "./generated/pipeline.js";

type Json = Record<string, unknown>;

const engine = await testEngine();
const call = (name: string, args: Json) => engine.handle(envelope("tools/call", { name, arguments: args }));
const key = (name: string, args: Json) => `${name}|${JSON.stringify(Object.fromEntries(Object.entries(args).sort()))}`;

interface Scene {
  view: string;
  html: string;
  prompt: string;
  tool: string;
  args: Json;
}

const SCENES: Scene[] = [
  { view: "offres", html: offres, prompt: "Mes meilleures offres de stage", tool: "meilleures_offres", args: {} },
  { view: "echeances", html: echeances, prompt: "Qu'est-ce qui ferme bientôt ?", tool: "echeances", args: { jours: 30 } },
  {
    view: "offre",
    html: offre,
    prompt: "Montre-moi l'offre d'Epsilon Labs",
    tool: "offre",
    args: { id: "66666666-6666-4666-8666-666666666666" },
  },
  { view: "pipeline", html: pipeline, prompt: "Où en sont mes candidatures ?", tool: "suivi", args: {} },
];

async function callsFor(s: Scene, result: Json): Promise<Record<string, Json>> {
  const out: Record<string, Json> = {};
  const sc = (result.structuredContent ?? {}) as Json;
  const list = ((sc.offres ?? sc.resultats ?? []) as Json[]).map((o) => String(o.id));
  for (const id of list) out[key("offre", { id })] = await call("offre", { id });
  if (s.tool === "echeances")
    for (const jours of [7, 14, 30]) out[key("echeances", { ...s.args, jours })] = await call("echeances", { ...s.args, jours });
  return out;
}

function hostPage(s: Scene, theme: "dark" | "light", result: Json, calls: Record<string, Json>): string {
  const bg = theme === "dark" ? "#262624" : "#faf9f5";
  const ink = theme === "dark" ? "#e8e6dc" : "#3d3d3a";
  const bubble = theme === "dark" ? "#141413" : "#f0eee6";
  const data = JSON.stringify({ html: s.html, args: s.args, result, calls, theme }).replace(/</g, "\\u003c");
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Aperçu ${s.view} (${theme})</title>
<style>
  /* Un hôte déclare son schéma : sinon Chromium rend opaque une iframe d'un autre schéma (coins visibles). */
  :root { color-scheme: ${theme}; }
  body { margin: 0; background: ${bg}; color: ${ink}; font: 15px/1.5 system-ui, sans-serif; }
  .chat { max-width: 820px; margin: 0 auto; padding: 32px 20px; }
  .ask { margin: 0 0 18px auto; width: fit-content; max-width: 80%; padding: 10px 14px; border-radius: 14px; background: ${bubble}; }
  iframe { display: block; width: 100%; height: 120px; border: 0; }
  @media (max-width: 480px) { .chat { padding: 16px 10px; } }
</style></head><body><div class="chat"><p class="ask">${s.prompt}</p><iframe id="v" sandbox="allow-scripts" title="Vue Kairo"></iframe></div>
<script>
const D = ${data};
const key = (n, a) => n + "|" + JSON.stringify(Object.fromEntries(Object.entries(a || {}).sort()));
const frame = document.getElementById("v");
const send = (m) => frame.contentWindow.postMessage(Object.assign({ jsonrpc: "2.0" }, m), "*");
window.addEventListener("message", (e) => {
  if (e.source !== frame.contentWindow) return;
  const m = e.data || {};
  if (m.method === "ui/initialize") send({ id: m.id, result: { protocolVersion: "2026-01-26", hostInfo: { name: "apercu", version: "0" },
    hostCapabilities: { openLinks: {}, serverTools: {} }, hostContext: { theme: D.theme, locale: "fr-FR", timeZone: "UTC", displayMode: "inline", availableDisplayModes: ["inline", "fullscreen"], platform: "web" } } });
  else if (m.method === "ui/notifications/initialized") { send({ method: "ui/notifications/tool-input", params: { arguments: D.args } }); send({ method: "ui/notifications/tool-result", params: D.result }); }
  else if (m.method === "ui/notifications/size-changed") frame.style.height = m.params.height + "px";
  else if (m.method === "tools/call") { const r = D.calls[key(m.params.name, m.params.arguments)]; setTimeout(() => send(r ? { id: m.id, result: r } : { id: m.id, error: { code: -32000, message: "absent de l'aperçu" } }), 150); }
  else if (m.method === "ui/open-link") { send({ id: m.id, result: {} }); window.open(m.params.url, "_blank", "noopener"); }
  else if (m.method === "ui/request-display-mode") send({ id: m.id, result: { mode: "inline" } });
});
frame.srcdoc = D.html;
</script></body></html>`;
}

const out = path.resolve(process.argv[2] ?? path.join(tmpdir(), "kairo-apps-preview"));
await mkdir(out, { recursive: true });
for (const s of SCENES) {
  const result = await call(s.tool, s.args);
  const calls = await callsFor(s, result);
  for (const theme of ["dark", "light"] as const)
    await writeFile(path.join(out, `${s.view}-${theme}.html`), hostPage(s, theme, result, calls));
}
process.stderr.write(`Aperçus écrits dans ${out}\n`);
