/**
 * Captures et faits mesurés de l'interrupteur, dans Chrome (canal « chrome », headless), sur labo.html.
 * Le trajet est photographié image par image en mettant les transitions CSS en pause et en les plaçant à
 * un instant précis (`document.getAnimations()`), donc chaque image est à l'instant qu'elle annonce.
 *
 *   cd app && npx tsx ../docs/kanban/interrupteurs/labo.mts && npx tsx ../docs/kanban/interrupteurs/captures.mts
 *
 * Écrit docs/kanban/interrupteurs/captures/ : reglages.png, capture.png, etats.png, 390.png, appui.png, focus.png,
 * trajet.png et retour.png (bandes d'images, une toutes les 20 ms), trajet-ralenti.gif (×3). ffmpeg (brew) pour
 * les bandes et le GIF. Chaque ligne « OK / ÉCHEC » est un fait mesuré ; sortie 1 si l'un échoue.
 */
import { createRequire } from "node:module";
import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";

const DIR = import.meta.dirname;
const ROOT = join(DIR, "../../..");
// playwright-core de extension/ (comme docs/kanban/captures.mjs) ; `PLAYWRIGHT` pour en charger un autre.
const { chromium } = createRequire(join(ROOT, "extension/package.json"))(process.env.PLAYWRIGHT ?? "playwright-core") as typeof import("playwright-core");
const OUT = join(DIR, "captures");
const TMP = join(OUT, "_frames");
mkdirSync(TMP, { recursive: true });
const URL = `file://${join(DIR, "labo.html")}`;

let failed = 0;
function check(name: string, ok: boolean, detail = "") {
  if (!ok) failed++;
  console.log(`${ok ? "OK   " : "ÉCHEC"} ${name}${detail ? ` — ${detail}` : ""}`);
}
const browser = await chromium.launch({ channel: "chrome", headless: true });

type Geo = { w: number; left: number; right: number; checked: boolean; anims: number };
async function geo(page: import("playwright-core").Page, id = "sw-mail"): Promise<Geo> {
  return page.evaluate((id) => {
    const input = document.getElementById(id) as HTMLInputElement;
    const track = input.nextElementSibling as HTMLElement;
    const thumb = track.firstElementChild as HTMLElement;
    const t = track.getBoundingClientRect(), b = thumb.getBoundingClientRect();
    return { w: b.width, left: b.left - t.left, right: b.right - t.left, checked: input.checked, anims: document.getAnimations().length };
  }, id);
}
async function clipOf(page: import("playwright-core").Page, id = "sw-mail") {
  const b = await page.locator(`#${id} + .sw-track`).boundingBox();
  if (!b) throw new Error("rail introuvable");
  return { x: b.x - 10, y: b.y - 8, width: b.width + 20, height: b.height + 16 };
}
const pause = (page: import("playwright-core").Page) => page.evaluate(() => document.getAnimations().forEach((a) => a.pause()));
const seek = (page: import("playwright-core").Page, t: number) => page.evaluate((t) => document.getAnimations().forEach((a) => { a.currentTime = t; }), t);
const finish = (page: import("playwright-core").Page) => page.evaluate(() => document.getAnimations().forEach((a) => a.finish()));
const r1 = (n: number) => Math.round(n * 10) / 10;

/** Déclenche la bascule sans pointeur ni clavier (ni survol, ni appui, ni anneau), fige, mesure le trajet et,
 *  avec `prefix`, le photographie toutes les 20 ms dans la même passe (une transition finie disparaît : pas de
 *  seconde passe possible). */
async function travel(page: import("playwright-core").Page, name: string, toChecked: boolean, prefix?: string) {
  await page.evaluate(() => (document.getElementById("sw-mail") as HTMLInputElement).click());
  await pause(page);
  const g0 = await geo(page);
  check(`${name} : la bascule a pris (${toChecked ? "allumé" : "éteint"})`, g0.checked === toChecked && g0.anims >= 2, `${g0.anims} transitions`);
  const clip = prefix ? await clipOf(page) : null;
  let maxW = 0, tMax = 0, maxRight = 0, minLeft = 99, settled: number | null = null, frames = 0;
  for (let t = 0; t <= 400; t += 5) {
    await seek(page, t);
    const g = await geo(page);
    if (g.w > maxW) { maxW = g.w; tMax = t; }
    maxRight = Math.max(maxRight, g.right); minLeft = Math.min(minLeft, g.left);
    const at = toChecked ? Math.abs(g.left - 16) : Math.abs(g.left - 2);
    if (settled === null && t >= 100 && at < 0.3 && Math.abs(g.w - 16) < 0.3) settled = t;
    else if (settled !== null && (at >= 0.3 || Math.abs(g.w - 16) >= 0.3)) settled = null;
    if (clip && t % 20 === 0 && t <= 380) await page.screenshot({ path: join(TMP, `${prefix}-${String(frames++).padStart(3, "0")}.png`), clip });
  }
  const end = await geo(page);
  await finish(page);
  return { maxW, tMax, maxRight, minLeft, settled, end, frames };
}
async function frames(page: import("playwright-core").Page, prefix: string, step: number, until: number) {
  const clip = await clipOf(page);
  let i = 0;
  for (let t = 0; t <= until; t += step, i++) {
    await seek(page, t);
    await page.screenshot({ path: join(TMP, `${prefix}-${String(i).padStart(3, "0")}.png`), clip });
  }
  return i;
}

// ---------- 720 px, pointeur fin ----------
{
  const page = await browser.newPage({ viewport: { width: 720, height: 980 }, deviceScaleFactor: 3 });
  page.on("pageerror", (e) => { failed++; console.log(`ÉCHEC pageerror : ${String(e).slice(0, 200)}`); });
  page.on("console", (m) => { if (m.type() === "error") { failed++; console.log(`ÉCHEC console.error : ${m.text().slice(0, 200)}`); } });
  await page.goto(URL);
  await page.waitForTimeout(200);

  const named = page.getByRole("switch", { name: "Recevoir l'e-mail du jour", exact: true });
  check("rôle switch, nom accessible = libellé visible (le premier est #sw-mail)", (await named.count()) === 5 && (await named.first().getAttribute("id")) === "sw-mail", `${await named.count()} trouvés`);
  const rest = await geo(page);
  check("repos éteint : pastille 16 px, à 2 px du bord", Math.abs(rest.w - 16) < 0.2 && Math.abs(rest.left - 2) < 0.2, `w ${r1(rest.w)} left ${r1(rest.left)}`);

  await page.locator("#reglages").screenshot({ path: join(OUT, "reglages.png") });
  await page.locator("#capture").screenshot({ path: join(OUT, "capture.png") });
  await page.locator("#etats").screenshot({ path: join(OUT, "etats.png") });

  // Appui sur le texte de l'étiquette (pas sur le rail) : la pastille s'élargit, ancrée côté départ.
  const text = await page.locator('label[for="sw-mail"] .sw-text').boundingBox();
  if (!text) throw new Error("étiquette introuvable");
  await page.mouse.move(text.x + 20, text.y + text.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(160);
  const pressed = await geo(page);
  check("appui (sur le texte) : pastille 21 px, bord gauche immobile, rien de basculé", Math.abs(pressed.w - 21) < 0.3 && Math.abs(pressed.left - 2) < 0.2 && !pressed.checked, `w ${r1(pressed.w)} left ${r1(pressed.left)}`);
  await page.screenshot({ path: join(OUT, "appui.png"), clip: await clipOf(page) });
  // Sortir le pointeur de l'étiquette avant de relâcher : rien ne bascule, la pastille revient.
  await page.mouse.move(text.x + 20, text.y + 120, { steps: 4 });
  await page.waitForTimeout(450);
  const out = await geo(page);
  console.log(`info  pointeur sorti, bouton encore enfoncé : pastille ${r1(out.w)} px (Chrome garde :active jusqu'au relâché si 21)`);
  await page.mouse.up();
  await page.waitForTimeout(450);
  const cancelled = await geo(page);
  check("relâcher hors de l'étiquette : rien ne bascule, pastille revenue à 16 px", !cancelled.checked && Math.abs(cancelled.w - 16) < 0.3, `w ${r1(cancelled.w)} checked ${cancelled.checked}`);
  await page.mouse.move(600, 900);

  // Trajet éteint → allumé, image par image.
  const go = await travel(page, "éteint → allumé", true, "trajet");
  check("trajet : la pastille s'étire en largeur (max entre 21 et 25 px), tôt dans le trajet", go.maxW >= 21 && go.maxW <= 25 && go.tMax <= 120, `max ${r1(go.maxW)} px à ${go.tMax} ms`);
  check("trajet : le bord avant dépasse l'arrivée d'au plus 2 px et reste dans le rail", go.maxRight - 32 <= 2 && go.maxRight <= 34, `dépassement ${r1(go.maxRight - 32)} px`);
  check("trajet : au repos avant 300 ms, pastille 16 px à 16 px du bord", go.settled !== null && go.settled <= 300 && Math.abs(go.end.w - 16) < 0.2 && Math.abs(go.end.left - 16) < 0.2, `repos à ${go.settled} ms, fin w ${r1(go.end.w)} left ${r1(go.end.left)}`);
  const n1 = go.frames;
  // GIF ralenti du même trajet (éteint → allumé) : on repasse à éteint, puis on rejoue en photographiant.
  await page.evaluate(() => (document.getElementById("sw-mail") as HTMLInputElement).click());
  await finish(page);
  await page.evaluate(() => (document.getElementById("sw-mail") as HTMLInputElement).click());
  await pause(page); await seek(page, 0);
  const nGif = await frames(page, "gif", 8, 400);
  await finish(page);
  // retour (allumé → éteint), même méthode
  const back = await travel(page, "allumé → éteint", false, "retour");
  check("retour : étirement symétrique (max entre 21 et 25 px), dépassement ≤ 2 px à gauche", back.maxW >= 21 && back.maxW <= 25 && 2 - back.minLeft <= 2 && back.minLeft >= 0, `max ${r1(back.maxW)} px à ${back.tMax} ms, bord gauche au plus à ${r1(2 - back.minLeft)} px avant l'arrivée`);
  const n2 = back.frames;

  // Clavier : Tab jusqu'à l'interrupteur (deux boutons avant lui), Espace puis Entrée.
  await page.mouse.click(360, 40);
  for (let i = 0; i < 3; i++) await page.keyboard.press("Tab");
  check("Tab atteint l'interrupteur", await page.evaluate(() => document.activeElement?.id === "sw-mail"));
  await page.waitForTimeout(100);
  await page.screenshot({ path: join(OUT, "focus.png"), clip: await clipOf(page) });
  const ringed = await page.evaluate(() => getComputedStyle(document.querySelector("#sw-mail + .sw-track")!).outlineStyle);
  check("anneau de focus sur le rail au clavier", ringed === "solid", ringed);
  await page.keyboard.press("Space");
  await page.waitForTimeout(450);
  check("Espace bascule", (await geo(page)).checked);
  await page.keyboard.press("Enter");
  await page.waitForTimeout(450);
  check("Entrée bascule aussi", !(await geo(page)).checked);

  // Bandes d'images et GIF ralenti (ffmpeg).
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-framerate", "1", "-i", join(TMP, "trajet-%03d.png"), "-filter_complex", `tile=10x${Math.ceil(n1 / 10)}:padding=6:color=0x0f1117`, join(OUT, "trajet.png")]);
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-framerate", "1", "-i", join(TMP, "retour-%03d.png"), "-filter_complex", `tile=10x${Math.ceil(n2 / 10)}:padding=6:color=0x0f1117`, join(OUT, "retour.png")]);
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-framerate", "25", "-i", join(TMP, "gif-%03d.png"), "-filter_complex", "[0:v]split[a][b];[a]palettegen=stats_mode=full[p];[b][p]paletteuse=dither=none", join(OUT, "trajet-ralenti.gif")]);
  console.log(`bandes : ${n1} + ${n2} images (une toutes les 20 ms) ; GIF : ${nGif} images à 8 ms, joué à 25 i/s (≈ ×3)`);
  await page.close();
}

// ---------- Mouvement réduit : bascule nette, ni étirement ni rebond ----------
{
  const ctx = await browser.newContext({ viewport: { width: 720, height: 980 }, reducedMotion: "reduce" });
  const page = await ctx.newPage();
  await page.goto(URL);
  const text = await page.locator('label[for="sw-mail"] .sw-text').boundingBox();
  if (!text) throw new Error("étiquette introuvable");
  await page.mouse.move(text.x + 20, text.y + text.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(120);
  const pressed = await geo(page);
  check("mouvement réduit : l'appui n'étire pas (16 px)", Math.abs(pressed.w - 16) < 0.2, `w ${r1(pressed.w)}`);
  await page.mouse.up();
  await page.waitForTimeout(30);
  const after = await geo(page);
  check("mouvement réduit : bascule nette, pastille déjà à 16 px du bord, aucune transition de position", after.checked && Math.abs(after.left - 16) < 0.2 && Math.abs(after.w - 16) < 0.2, `left ${r1(after.left)} w ${r1(after.w)} anims ${after.anims}`);
  await ctx.close();
}

// ---------- 390 px, tactile ----------
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  await page.goto(URL);
  await page.waitForTimeout(200);
  const wrap = await page.evaluate(() => {
    const labels = [...document.querySelectorAll<HTMLElement>("#etats .switch")];
    const long = labels[labels.length - 1];
    const text = long.querySelector(".sw-text")!.getBoundingClientRect();
    const track = long.querySelector(".sw-track")!.getBoundingClientRect();
    return { lines: Math.round(text.height / 18), trackW: track.width, min: Math.min(...labels.map((l) => l.getBoundingClientRect().height)) };
  });
  check("390 px : le libellé long passe à la ligne, le rail garde 34 px", wrap.lines >= 2 && Math.abs(wrap.trackW - 34) < 0.5, `${wrap.lines} lignes, rail ${r1(wrap.trackW)} px`);
  check("390 px (tactile) : chaque interrupteur fait au moins 44 px de haut", wrap.min >= 44, `min ${r1(wrap.min)} px`);
  await page.locator("#etats").screenshot({ path: join(OUT, "390.png") });
  await ctx.close();
}

await browser.close();
rmSync(TMP, { recursive: true, force: true });
console.log(failed ? `\n${failed} ÉCHEC(S)` : "\nTout est vérifié.");
process.exit(failed ? 1 : 0);
