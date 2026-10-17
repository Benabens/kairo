/**
 * Labo autonome de l'interrupteur : la page `labo.html` est CONSTRUITE à partir du vrai composant
 * (components/ui/switch.tsx rendu par react-dom) et de la vraie feuille (tokens.css + bloc « Switch » de
 * globals.css) — rien n'est recopié à la main, donc rien ne peut dériver. Le labo ajoute seulement deux
 * commandes : « ralenti ×4 » (durées multipliées) et « mouvement réduit » (bascule nette, comme sous
 * prefers-reduced-motion) et un relevé en direct (largeur et dépassement de la pastille).
 *
 *   cd app && npx tsx ../docs/kanban/interrupteurs/labo.mts        # écrit docs/kanban/interrupteurs/labo.html
 */
import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
// react et react-dom sont ceux de app/ (le composant les y résout aussi : une seule instance). Le JSX du
// composant est compilé ici en React.createElement (tsconfig de Next : jsx preserve) : React doit être global
// AVANT que le composant soit chargé, d'où l'import dynamique.
const ROOT = join(import.meta.dirname, "../../..");
const APP = join(ROOT, "app");
const req = createRequire(join(APP, "package.json"));
const React = req("react") as typeof import("react");
const { createElement } = React;
(globalThis as { React?: typeof React }).React = React;
const { renderToStaticMarkup } = req("react-dom/server") as typeof import("react-dom/server");
const { Switch } = await import("../../../app/src/components/ui/switch");

const tokens = readFileSync(join(APP, "src/styles/tokens.css"), "utf8");
const globals = readFileSync(join(APP, "src/app/globals.css"), "utf8");
const start = globals.indexOf("/* ============ Switch (interrupteur partagé");
const end = globals.indexOf("/* ---- fin du bloc Switch ---- */", start);
const switchCss = globals.slice(start, end);
const ms = (name: string) => Number(tokens.match(new RegExp(`${name}:\\s*(\\d+)ms;`))?.[1]);
const slow = ["--t-switch", "--t-switch-lag", "--t-press", "--t-med"].map((n) => `${n}: ${ms(n) * 4}ms;`).join(" ");

// Chaque rendu statique repart de zéro : useId donnerait le même id à tous — on en donne un à chacun.
let n = 0;
const sw = (props: Parameters<typeof Switch>[0]) => renderToStaticMarkup(createElement(Switch, { id: `sw-${n++}`, ...props }));
const row = (title: string, help: string, control: string) =>
  `<div class="row"><div class="row-text"><b>${title}</b><small>${help}</small></div>${control}</div>`;

const html = `<!doctype html>
<html lang="fr" data-motion="">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Kairo — interrupteur (labo)</title>
<style>
${tokens}
/* next/font n'est pas là : même pile que l'app, Inter si elle est installée. */
:root { --font-inter: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
/* ---- bloc Switch de app/src/app/globals.css (copie générée) ---- */
${switchCss}
/* ---- labo ---- */
html { font-size: var(--fs-root); }
body { margin: 0; padding: 28px 26px 60px; background: var(--bg-app); color: var(--ink); font-family: var(--font-ui); font-size: 1.3rem; line-height: 1.45; }
h1 { font-size: 1.7rem; font-weight: 600; margin: 0 0 4px; }
.sub { color: var(--ink-3); margin: 0 0 18px; max-width: 640px; font-size: 1.25rem; }
.ctl { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin: 0 0 18px; }
.ctl button { background: var(--bg-panel); color: var(--ink-2); border: 1px solid var(--line); border-radius: var(--r-1); padding: 6px 10px; cursor: pointer; font: inherit; font-size: 1.2rem; }
.ctl button[aria-pressed="true"] { color: var(--ink); border-color: var(--accent-line); background: var(--accent-soft); }
.ctl .hint { color: var(--ink-4); font-size: 1.15rem; }
.card { background: var(--bg-panel); border: 1px solid var(--line); border-radius: var(--r-3); padding: 4px 16px; max-width: 560px; margin: 0 0 14px; }
.card h2 { font-size: 1.15rem; font-weight: 500; color: var(--ink-3); margin: 10px 0 2px; }
.row { display: flex; align-items: center; justify-content: space-between; gap: 18px; padding: 12px 0; border-bottom: 1px solid var(--line-soft); }
.row:last-child { border-bottom: 0; }
.row-text b { font-weight: 500; color: var(--ink); }
.row-text small { display: block; color: var(--ink-3); font-size: 1.15rem; }
.row .switch { color: var(--ink-2); }
.releve { font-family: var(--font-mono); font-size: 1.15rem; color: var(--ink-3); max-width: 560px; }
.releve b { color: var(--ink); font-weight: 500; }
html[data-motion="slow"] { ${slow} }
html[data-motion="reduce"] .sw-track { transition-duration: 0.01ms !important; transition-delay: 0s !important; }
html[data-motion="reduce"] .switch input:active:not(:checked) + .sw-track { --tr: 0px; }
html[data-motion="reduce"] .switch input:checked:active + .sw-track { --tl: 14px; --tr: 14px; }
@media (max-width: 420px) { body { padding: 18px 16px 40px; } .row { gap: 12px; } }
</style>
</head>
<body>
<h1>Interrupteur Kairo — labo</h1>
<p class="sub">Le vrai composant, la vraie feuille. Clique, appuie sans relâcher, sors le pointeur de l'étiquette avant de relâcher (rien ne change), Tab puis Espace ou Entrée. La pastille glisse, s'étire du côté où elle va en gardant ses bouts ronds, dépasse d'un pixel et revient.</p>
<div class="ctl">
  <button type="button" id="slow" aria-pressed="false">Ralenti ×4</button>
  <button type="button" id="reduce" aria-pressed="false">Mouvement réduit</button>
  <span class="hint">le relevé ci-dessous suit le premier interrupteur</span>
</div>
<div class="card" id="reglages">
  <h2>Comme dans Réglages</h2>
  ${row("E-mail du jour", "Les nouvelles offres qui atteignent ton seuil, une fois par jour.", sw({ label: "Recevoir l'e-mail du jour", name: "alertEmail", id: "sw-mail" }))}
  ${row("Notation par l'IA", "Les offres de ton catalogue reçoivent une note.", sw({ label: "Activée", defaultChecked: true }))}
</div>
<div class="card" id="capture">
  <h2>Comme dans la Capture (libellé + ligne d'effet)</h2>
  ${sw({ className: "cap-inter", label: "C'était un échange avec la personne", hint: "Le dernier échange passe à aujourd'hui.", defaultChecked: true })}
</div>
<div class="card" id="etats">
  <h2>États</h2>
  ${row("Repos", "éteint", sw({ label: "Recevoir l'e-mail du jour" }))}
  ${row("Repos", "allumé", sw({ label: "Recevoir l'e-mail du jour", defaultChecked: true }))}
  ${row("Désactivé", "éteint", sw({ label: "Recevoir l'e-mail du jour", disabled: true }))}
  ${row("Désactivé", "allumé", sw({ label: "Recevoir l'e-mail du jour", disabled: true, defaultChecked: true }))}
  ${row("Libellé long", "à 390 px il passe sur deux lignes, la pastille reste centrée", sw({ label: "Un libellé assez long pour passer sur deux lignes dans une fenêtre étroite" }))}
</div>
<p class="releve" id="releve">pastille : <b id="r-w">16</b> px de large · max depuis la dernière bascule : <b id="r-max">16</b> px · bord avant au plus à <b id="r-over">0</b> px au-delà de l'arrivée</p>
<script>
// Même geste que le composant : Entrée bascule (Espace est natif), jamais la soumission d'un formulaire.
document.addEventListener("keydown", (e) => {
  const t = e.target;
  if (e.key === "Enter" && t instanceof HTMLInputElement && t.getAttribute("role") === "switch") { e.preventDefault(); t.click(); }
});
const html = document.documentElement;
for (const id of ["slow", "reduce"]) {
  document.getElementById(id).addEventListener("click", (e) => {
    const on = html.dataset.motion !== id;
    html.dataset.motion = on ? id : "";
    for (const b of document.querySelectorAll(".ctl button")) b.setAttribute("aria-pressed", String(b.id === id && on));
  });
}
// Relevé en direct du premier interrupteur : largeur de la pastille et dépassement du bord avant.
const input = document.getElementById("sw-mail"), track = input.nextElementSibling, thumb = track.firstElementChild;
let max = 16, over = 0;
input.addEventListener("change", () => { max = 16; over = 0; });
const w = document.getElementById("r-w"), m = document.getElementById("r-max"), o = document.getElementById("r-over");
(function tick() {
  const t = track.getBoundingClientRect(), b = thumb.getBoundingClientRect();
  const width = b.width, right = b.right - t.left, left = b.left - t.left;
  max = Math.max(max, width);
  over = Math.max(over, input.checked ? right - 32 : 2 - left);
  w.textContent = width.toFixed(1); m.textContent = max.toFixed(1); o.textContent = Math.max(0, over).toFixed(1);
  requestAnimationFrame(tick);
})();
</script>
</body>
</html>
`;
writeFileSync(join(ROOT, "docs/kanban/interrupteurs/labo.html"), html);
console.log("→ docs/kanban/interrupteurs/labo.html");
