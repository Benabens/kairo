/**
 * Administration › mouvement (admin v3, finition 2) : ce que les feuilles `styles/admin*.css` ont le droit
 * d'animer. Contrôle statique, sans navigateur : il lit chaque `transition`, chaque `animation` et chaque
 * `@keyframes`, et refuse
 *   - une propriété de mise en page (largeur, hauteur, marge, position…), une ombre, un filtre, `all`,
 *     ou un raccourci qui en cache plusieurs (`background`) ;
 *   - une durée ou une courbe écrite en dur : seuls les tokens (`--t-*`, `--ease*`, `--adm-pulse`), `linear`
 *     et le zéro de la coupure (0s, 0.01ms) passent.
 * Les règles viennent du brief (docs/plans/admin-v3-finition-2.md § Règles), pas du code qu'elles jugent.
 * Ce que le navigateur seul peut dire (reprise sans saut, sortie plus courte que l'entrée, mouvement
 * réduit élément par élément) est mesuré par docs/plans/admin-v3-finition-2/bench/check_motion.py.
 */
import { strict as assert } from "node:assert";
import { readdirSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

/** Ce qui peut bouger sans mise en page : le déplacement, le fondu, une couleur d'état, le masque existant. */
const ANIMABLE = new Set([
  "transform", "translate", "scale", "rotate", "opacity", "clip-path", "visibility",
  "color", "background-color", "border-color", "outline-color", "fill", "stroke",
]);
const KEYFRAME_PROPS = new Set(["transform", "translate", "scale", "rotate", "opacity", "clip-path"]);
const TIME_TOKEN = /^var\(--(t-[a-z-]+|adm-pulse)\)$/;
const EASE_TOKEN = /^(linear|var\(--ease[a-z-]*\))$/;
const ZERO = /^(0|0s|0ms|0?\.01ms)$/;
const TIME_LITERAL = /^-?(\d+\.?\d*|\.\d+)m?s$/;
const EASE_LITERAL = /^(ease|ease-in|ease-out|ease-in-out|step-start|step-end|cubic-bezier\(.*\)|steps\(.*\)|linear\(.*\))$/;
const ANIMATION_WORDS = new Set(["infinite", "alternate", "alternate-reverse", "reverse", "normal", "forwards", "backwards", "both", "none", "running", "paused"]);

/** Découpe hors parenthèses : `a 1s cubic-bezier(0, 1, 0, 1), b` → deux morceaux. */
function split(value: string, sep: "," | " "): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = "";
  for (const ch of value) {
    if (ch === "(") depth += 1;
    if (ch === ")") depth -= 1;
    if (depth === 0 && (sep === "," ? ch === "," : /\s/.test(ch))) {
      if (cur.trim()) out.push(cur.trim());
      cur = "";
    } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

function timeOrEaseFault(word: string): string | null {
  if (TIME_TOKEN.test(word) || EASE_TOKEN.test(word) || ZERO.test(word)) return null;
  if (TIME_LITERAL.test(word)) return `durée en dur « ${word} »`;
  if (EASE_LITERAL.test(word)) return `courbe en dur « ${word} »`;
  return null;
}

/** Les fautes de mouvement d'une feuille : une phrase par faute, vide si tout est en règle. */
export function motionFaults(css: string): string[] {
  const faults: string[] = [];
  const src = css.replace(/\/\*[\s\S]*?\*\//g, "");

  // Une accolade de travers : la feuille ne se compile plus, et tout ce qu'elle dit du mouvement tombe avec.
  let depth = 0;
  for (const ch of src.replace(/"[^"]*"|'[^']*'/g, "")) {
    if (ch === "{") depth += 1;
    else if (ch === "}" && --depth < 0) break;
  }
  if (depth < 0) faults.push("accolade fermante en trop");
  else if (depth > 0) faults.push("accolade non fermée");

  for (const m of src.matchAll(/@keyframes\s+([\w-]+)\s*\{((?:[^{}]*\{[^{}]*\})*)[^{}]*\}/g)) {
    for (const d of m[2].matchAll(/([\w-]+)\s*:/g)) {
      if (!KEYFRAME_PROPS.has(d[1])) faults.push(`@keyframes ${m[1]} anime « ${d[1]} »`);
    }
  }
  const flat = src.replace(/@keyframes\s+[\w-]+\s*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, "");

  for (const m of flat.matchAll(/(?:^|[;{\s])(transition|transition-property|transition-duration|transition-timing-function|animation|animation-duration|animation-timing-function)\s*:\s*([^;}]+)/g)) {
    const prop = m[1];
    const value = m[2].replace(/!important/g, "").trim();
    if (value === "none" || value === "inherit" || value === "initial" || value === "unset") continue;
    for (const item of split(value, ",")) {
      const words = split(item, " ");
      if (prop === "transition" || prop === "transition-property") {
        const target = words[0];
        if (target === "all") faults.push(`${prop} sur « all »`);
        else if (!ANIMABLE.has(target) && !TIME_TOKEN.test(target) && !ZERO.test(target) && !TIME_LITERAL.test(target)) faults.push(`${prop} sur « ${target} »`);
        else if (prop === "transition" && !ANIMABLE.has(target)) faults.push(`transition sans propriété nommée (« ${item} » vaut « all »)`);
      }
      const rest = prop === "transition" ? words.slice(1) : prop === "transition-property" ? [] : words;
      for (const w of rest) {
        if (prop.startsWith("animation") && (ANIMATION_WORDS.has(w) || /^\d+$/.test(w))) continue;
        const fault = timeOrEaseFault(w);
        if (fault) faults.push(`${prop} : ${fault}`);
      }
    }
  }
  return faults;
}

describe("motionFaults : la règle, sur des feuilles écrites à la main", () => {
  it("laisse passer un glissement, un fondu et une couleur aux durées des tokens", () => {
    assert.deepEqual(motionFaults(".a { transition: transform var(--t-med) var(--ease), opacity var(--t-fast) linear; }"), []);
    assert.deepEqual(motionFaults(".a { transition: color var(--t-fast), background-color var(--t-fast) var(--ease), border-color var(--t-fast); }"), []);
    assert.deepEqual(motionFaults(".a { transition: opacity var(--t-fast) linear, visibility 0s var(--t-fast); }"), []);
    assert.deepEqual(motionFaults(".a { transition: none !important; } .b { transition-duration: 0.01ms !important; }"), []);
  });
  it("refuse une propriété de mise en page, une ombre, un filtre", () => {
    assert.deepEqual(motionFaults(".a { transition: width var(--t-med) var(--ease); }"), ["transition sur « width »"]);
    assert.deepEqual(motionFaults(".a { transition: opacity var(--t-fast), margin-left var(--t-med); }"), ["transition sur « margin-left »"]);
    assert.deepEqual(motionFaults(".a { transition: box-shadow var(--t-fast); }"), ["transition sur « box-shadow »"]);
    assert.deepEqual(motionFaults(".a { transition-property: height, filter; }"), ["transition-property sur « height »", "transition-property sur « filter »"]);
    assert.deepEqual(motionFaults(".a { transition: top var(--t-fast), left var(--t-fast); }"), ["transition sur « top »", "transition sur « left »"]);
  });
  it("refuse `all`, dit ou sous-entendu, et le raccourci `background`", () => {
    assert.deepEqual(motionFaults(".a { transition: all var(--t-fast); }"), ["transition sur « all »"]);
    assert.deepEqual(motionFaults(".a { transition: var(--t-fast) var(--ease); }"), ["transition sans propriété nommée (« var(--t-fast) var(--ease) » vaut « all »)"]);
    assert.deepEqual(motionFaults(".a { transition: background var(--t-fast) var(--ease); }"), ["transition sur « background »"]);
  });
  it("refuse une durée ou une courbe écrite en dur", () => {
    assert.deepEqual(motionFaults(".a { transition: transform 200ms var(--ease); }"), ["transition : durée en dur « 200ms »"]);
    assert.deepEqual(motionFaults(".a { transition: opacity var(--t-fast) ease-in; }"), ["transition : courbe en dur « ease-in »"]);
    assert.deepEqual(motionFaults(".a { transition: opacity .2s cubic-bezier(0.4, 0, 0.2, 1); }"), ["transition : durée en dur « .2s »", "transition : courbe en dur « cubic-bezier(0.4, 0, 0.2, 1) »"]);
    assert.deepEqual(motionFaults(".a { animation: pulse 1.2s var(--ease) infinite alternate; }"), ["animation : durée en dur « 1.2s »"]);
    assert.deepEqual(motionFaults(".a { animation: pulse var(--adm-pulse) var(--ease) infinite alternate; }"), []);
  });
  it("dans un @keyframes, seuls transform, opacity et clip-path", () => {
    assert.deepEqual(motionFaults("@keyframes ok { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; } }"), []);
    assert.deepEqual(motionFaults("@keyframes grow { from { height: 0; } to { height: 40px; } }"), ["@keyframes grow anime « height »", "@keyframes grow anime « height »"]);
    assert.deepEqual(motionFaults("@keyframes glow { 50% { box-shadow: 0 0 8px red; } }"), ["@keyframes glow anime « box-shadow »"]);
  });
  it("un commentaire ne compte pas", () => {
    assert.deepEqual(motionFaults("/* transition: all 300ms ease-in */ .a { color: red; }"), []);
  });
  it("refuse une accolade en trop ou non fermée (la feuille ne se compile plus, ses règles de mouvement tombent)", () => {
    assert.deepEqual(motionFaults("@media (prefers-reduced-motion: reduce) { .a { transition: none; } } }"), ["accolade fermante en trop"]);
    assert.deepEqual(motionFaults("@media (prefers-reduced-motion: reduce) { .a { transition: none; }"), ["accolade non fermée"]);
  });
});

describe("les feuilles de l'administration", () => {
  const dir = fileURLToPath(new URL("../../styles/", import.meta.url));
  const sheets = readdirSync(dir).filter((f) => /^admin.*\.css$/.test(f)).sort();

  it("les huit feuilles sont là (une feuille de plus entre d'office dans le contrôle)", () => {
    for (const f of ["admin.css", "admin-shell.css", "admin-palette.css", "admin-pages.css", "admin-comptes.css", "admin-argent.css", "admin-sante.css", "admin-finition.css"]) {
      assert.ok(sheets.includes(f), `${f} manque`);
    }
  });

  for (const f of sheets) {
    it(`${f} : rien d'autre que transform, opacity et des couleurs, aux durées et courbes des tokens`, () => {
      assert.deepEqual(motionFaults(readFileSync(dir + f, "utf8")), []);
    });
  }
});
