/**
 * Interrupteur partagé (components/ui/switch.tsx) : la feuille et les tokens tiennent leurs promesses.
 *  - `--ease-spring` est le ressort échantillonné par scripts/design/spring.mjs (période 220 ms, rebond 0,38),
 *    jamais une courbe à la main ; `--t-switch` est la durée de cet échantillon ; dépassement ≈ 1,2 px sur 14 px ;
 *  - la pastille bouge en transform + largeur dérivée : aucune transition sur left / margin / width / all, pas de scaleX ;
 *  - l'étirement (retard du bord arrière) et l'appui n'existent que sous prefers-reduced-motion: no-preference ;
 *  - plus aucune case `r-check` : les quatre interrupteurs passent par le composant.
 *
 *   cd app && npx tsx --test src/lib/__tests__/switch.test.mts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { springLinear } from "../../../../scripts/design/spring.mjs";

const APP = join(import.meta.dirname, "../../..");
const tokens = readFileSync(join(APP, "src/styles/tokens.css"), "utf8");
const globals = readFileSync(join(APP, "src/app/globals.css"), "utf8");

function switchBlock(): string {
  const start = globals.indexOf("/* ============ Switch (interrupteur partagé");
  assert.ok(start > 0, "bloc Switch absent de globals.css");
  const end = globals.indexOf("/* ---- fin du bloc Switch ---- */", start);
  // Les règles seules : les commentaires citent :active et scaleX pour dire ce qu'on ne fait pas.
  return globals.slice(start, end > 0 ? end : undefined).replace(/\/\*[\s\S]*?\*\//g, "");
}

test("--ease-spring est le ressort échantillonné (220 ms, rebond 0,38) et --t-switch sa durée", () => {
  const curve = tokens.match(/--ease-spring:\s*(linear\([^)]*\));/)?.[1];
  const duration = Number(tokens.match(/--t-switch:\s*(\d+)ms;/)?.[1]);
  const expected = springLinear(220, 0.38, 32);
  assert.equal(curve, expected.linear);
  assert.equal(duration, expected.duration);
  assert.ok(expected.peak > 1.07 && expected.peak < 1.1, `dépassement ${expected.peak}`);
  assert.ok(expected.peak * 14 - 14 < 2, "dépassement au-delà de 2 px sur la course");
});

test("la pastille bouge en transform + largeur dérivée, jamais left / margin / width / all, jamais scaleX", () => {
  const block = switchBlock();
  assert.match(block, /@property --tl \{ syntax: "<length>"/);
  assert.match(block, /@property --tr \{ syntax: "<length>"/);
  assert.match(block, /transform: translateX\(var\(--tl\)\)/);
  assert.match(block, /width: calc\(16px \+ var\(--tr\) - var\(--tl\)\)/);
  assert.doesNotMatch(block, /scaleX/);
  for (const m of block.matchAll(/transition:\s*([^;]+);/g)) {
    const props = m[1].split(",").map((d) => d.trim().split(/\s+/)[0]);
    for (const p of props) assert.ok(!["left", "right", "margin", "width", "all", "transform"].includes(p), `transition sur ${p}`);
  }
});

test("étirement, retard du bord arrière et appui : seulement sous prefers-reduced-motion: no-preference", () => {
  const block = switchBlock();
  const i = block.indexOf("@media (prefers-reduced-motion: no-preference)");
  assert.ok(i > 0);
  const still = block.slice(0, i);
  assert.doesNotMatch(still, /:active/);
  assert.doesNotMatch(still, /--t-switch-lag|--ease-spring|--t-press/);
  const moving = block.slice(i);
  assert.match(moving, /input:active:not\(:disabled\) \+ \.sw-track \{\s*--tr: 5px/);
  assert.match(moving, /input:checked:active:not\(:disabled\) \+ \.sw-track \{\s*--tl: 9px; --tr: 14px/);
});

test("plus aucune case r-check dans l'app : les interrupteurs passent par le composant", () => {
  const hits: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(tsx?|css|mts)$/.test(name) && !p.endsWith("switch.test.mts") && readFileSync(p, "utf8").includes("r-check")) hits.push(p);
    }
  };
  walk(join(APP, "src"));
  assert.deepEqual(hits, []);
  const uses = ["components/settings/settings-form.tsx", "components/onboarding/steps.tsx", "components/reseau/capture-flow.tsx", "components/reseau/contact-modal.tsx"];
  for (const f of uses) assert.match(readFileSync(join(APP, "src", f), "utf8"), /<Switch\b/, f);
});
