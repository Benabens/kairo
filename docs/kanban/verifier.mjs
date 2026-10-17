// Vérification du tableau du Pipeline dans Chrome : chaque ligne est un fait mesuré.
//
//   cd app && npm run build && npx next start -p 3091        # sans .env.local : données de démonstration
//   PLAYWRIGHT=<…/playwright-core/index.mjs> node docs/kanban/verifier.mjs
//
// `PLAYWRIGHT` : le module à charger quand playwright-core n'est pas installé à côté (celui de
// `extension/node_modules` convient). Chrome installé sur la machine (canal « chrome »). Les
// rangs et les comptes attendus sont ceux des données de démonstration (`app/src/lib/mock-data.ts`).
const { chromium } = await import(process.env.PLAYWRIGHT ?? "playwright-core");

const BASE = process.env.BASE ?? "http://localhost:3091";
const browser = await chromium.launch({ channel: "chrome", headless: true });
let failed = 0;
function check(name, ok, detail = "") {
  if (!ok) failed++;
  console.log(`${ok ? "OK  " : "ÉCHEC"} ${name}${detail ? ` — ${detail}` : ""}`);
}
function watch(page, tag) {
  page.on("console", (m) => { if (m.type() === "error") { failed++; console.log(`ÉCHEC [${tag}] console.error: ${m.text().slice(0, 240)}`); } });
  page.on("pageerror", (e) => { failed++; console.log(`ÉCHEC [${tag}] pageerror: ${String(e).slice(0, 240)}`); });
}
async function open(page) {
  await page.goto(`${BASE}/pipeline`, { waitUntil: "networkidle" });
  await page.waitForSelector(".board .card");
  await page.waitForTimeout(900);
}
const noOverflowX = (page) => page.evaluate(() => {
  const w = document.querySelector(".boardwrap");
  return w.scrollWidth <= w.clientWidth && document.documentElement.scrollWidth <= window.innerWidth;
});
/** Rectangles de toutes les cartes du tableau (hors emplacement et copie tenue en main). */
const rects = (page, except = "") => page.evaluate((except) => Object.fromEntries(
  [...document.querySelectorAll(".board .card[data-id]")].filter((el) => el.dataset.id !== except)
    .map((el) => { const r = el.getBoundingClientRect(); return [el.dataset.id, [r.x, r.y, r.width, r.height].map((v) => Math.round(v * 10) / 10)]; }),
), except);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const box = async (loc) => { const b = await loc.boundingBox(); return b && [b.x, b.y, b.width, b.height].map((v) => Math.round(v * 10) / 10); };
const colOf = (page, id) => page.evaluate((id) => document.querySelector(`.card[data-id="${id}"]`)?.closest("[data-col]")?.dataset.col ?? null, id);
const count = (page, col) => page.locator(`[data-col="${col}"] .col-count`).first().innerText();

async function grab(page, card) {
  const b = await card.boundingBox();
  const at = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x + 9, at.y + 3, { steps: 3 });
  return at;
}
async function over(page, col, dy = 200) {
  const b = await page.locator(`[data-col="${col}"]`).boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + dy, { steps: 12 });
  return b;
}

/* ------------------------------ 1440 px ------------------------------ */
{
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  watch(page, "1440");
  await open(page);
  check("1440 : pas de défilement horizontal au repos", await noOverflowX(page));

  // 1. Saisie : la carte se soulève, rien ne bouge autour.
  const card = page.locator('[data-col="applied"] .card').first();
  const id = await card.getAttribute("data-id");
  const before = await rects(page);
  await grab(page, card);
  await page.waitForTimeout(500);
  const lifted = await page.evaluate(() => {
    const el = document.querySelector(".drag-layer .card.lifted");
    if (!el) return null;
    const m = new DOMMatrix(getComputedStyle(el).transform);
    return { angle: Math.round(Math.atan2(m.b, m.a) * 1800 / Math.PI) / 10, scale: Math.round(Math.hypot(m.a, m.b) * 1000) / 1000, shadow: getComputedStyle(el, "::after").boxShadow !== "none", opacity: getComputedStyle(el, "::after").opacity };
  });
  check("saisie : carte inclinée de 3°, agrandie, avec ombre", lifted && lifted.angle === 3 && lifted.scale === 1.03 && lifted.shadow && lifted.opacity === "1", JSON.stringify(lifted));
  check("saisie : aucune carte ne bouge (la carte d'origine garde sa place et sa taille)", same(before, await rects(page)));
  check("saisie : la carte d'origine est vidée (emplacement)", await page.locator(`.card.ghost[data-id="${id}"]`).count() === 1);

  // 2. Au-dessus d'une autre colonne : l'emplacement s'ouvre une fois, à la taille de la carte.
  await over(page, "interview", 200);
  await page.waitForTimeout(400);
  const slot = await box(page.locator('[data-col="interview"] .card-slot[data-open] .card'));
  const others = await rects(page, id);
  check("survol : un seul emplacement ouvert", await page.locator(".card-slot[data-open]").count() === 1);
  check("survol : la colonne de départ ne bouge pas", same(Object.entries(before).filter(([k, v]) => v[0] < slot[0] - 50), Object.entries(await rects(page)).filter(([k, v]) => v[0] < slot[0] - 50)));
  await over(page, "interview", 420);
  await page.waitForTimeout(250);
  await over(page, "interview", 90);
  await page.waitForTimeout(250);
  check("survol : bouger dans la colonne ne déplace rien (l'emplacement ne suit pas le pointeur)", same(others, await rects(page, id)) && same(slot, await box(page.locator('[data-col="interview"] .card-slot[data-open] .card'))));

  // 3. Dépose : la carte arrive exactement dans l'emplacement.
  await page.mouse.up();
  await page.waitForTimeout(70);
  check("dépose : la carte tenue rejoint sa place en un trajet (elle est encore en route à 70 ms)", await page.locator(".drag-layer .card.lifted").count() === 1);
  await page.waitForTimeout(530);
  const landed = await box(page.locator(`.card[data-id="${id}"]`));
  check("dépose : la carte est dans la colonne Entretien", await colOf(page, id) === "interview");
  check("dépose : la carte occupe exactement l'emplacement (aucun saut)", same(slot, landed), `emplacement ${slot} · carte ${landed}`);
  check("dépose : plus de copie tenue en main, plus d'emplacement", await page.locator(".drag-layer .card").count() === 0 && await page.locator(".card-slot").count() === 0 && await page.locator(".card.ghost").count() === 0);
  check("dépose : la carte est visible", await page.locator(`.card[data-id="${id}"]`).evaluate((el) => getComputedStyle(el).opacity) === "1");

  // 4. Annuler : Échap, puis dépose hors du tableau.
  const steady = await rects(page);
  await grab(page, page.locator(`.card[data-id="${id}"]`));
  await over(page, "saved", 200);
  await page.waitForTimeout(200);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await page.waitForTimeout(500);
  check("Échap : la carte reprend sa place, rien n'a bougé", await colOf(page, id) === "interview" && same(steady, await rects(page)));
  await grab(page, page.locator(`.card[data-id="${id}"]`));
  await page.mouse.move(700, 30, { steps: 10 });
  await page.waitForTimeout(150);
  await page.mouse.up();
  await page.waitForTimeout(500);
  check("dépose hors du tableau : la carte reprend sa place", await colOf(page, id) === "interview" && same(steady, await rects(page)));
  await grab(page, page.locator(`.card[data-id="${id}"]`));
  await over(page, "interview", 300);
  await page.mouse.up();
  await page.waitForTimeout(500);
  check("dépose dans sa propre colonne : rien ne change", same(steady, await rects(page)));
  // Un clic simple (sans glisser) ouvre toujours la fiche.
  await page.locator(`.card[data-id="${id}"] .card-foot`).click();
  await page.waitForTimeout(300);
  check("clic sur une carte : la fiche s'ouvre", await page.locator(".modal, [role=dialog]").count() > 0);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);

  // 5. Limite d'en-cours.
  check("limite par défaut : Entretien n/4, Réponse n/5, aucune ailleurs", /\/4$/.test(await count(page, "interview")) && /\/5$/.test(await count(page, "replied")) && !/\//.test(await count(page, "saved")) && !/\//.test(await count(page, "applied")) && !/\//.test(await count(page, "offer")), [await count(page, "saved"), await count(page, "applied"), await count(page, "replied"), await count(page, "interview"), await count(page, "offer")].join(" · "));
  await page.locator('[data-col="interview"] .col-more').click();
  await page.locator('[data-col="interview"] .col-menu input').fill("2");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(150);
  const pill = page.locator('[data-col="interview"] .col-count');
  check("limite atteinte : « 2/2 » en ambre, et dite à un lecteur d'écran", await pill.innerText() === "2/2" && await pill.getAttribute("data-wip") === "reached" && /limite d'en-cours de 2 atteinte/.test(await page.locator('[data-col="interview"] .col-head .sr-only').innerText()), await page.locator('[data-col="interview"] .col-head .sr-only').innerText());
  const amber = await pill.evaluate((el) => getComputedStyle(el).color);
  const plain = await page.locator('[data-col="saved"] .col-count').evaluate((el) => getComputedStyle(el).color);
  check("limite atteinte : la couleur du compteur change", amber !== plain, `${amber} / ${plain}`);
  check("réglages : Entrée referme et rend le focus au bouton", await page.evaluate(() => document.activeElement?.classList.contains("col-more")));
  await page.locator('[data-col="saved"] .col-more').click();
  await page.locator('[data-col="saved"] .col-menu input').fill("3");
  await page.keyboard.press("Escape");
  check("limite posée sur Wishlist : 1/3 ; Échap referme", await count(page, "saved") === "1/3" && await page.locator(".col-menu").count() === 0);
  await page.locator('[data-col="saved"] .col-more').click();
  await page.getByRole("button", { name: "Retirer" }).click();
  const backInField = await page.evaluate(() => document.activeElement?.tagName === "INPUT");
  await page.keyboard.press("Escape");
  check("limite retirée : compteur seul, le focus repart dans le champ, Échap ferme", await count(page, "saved") === "1" && backInField && await page.locator(".col-menu").count() === 0);

  // 6. Colonne repliée : étiquette, compteur, dépose, clavier.
  await page.locator('[data-col="offer"] .col-more').click();
  await page.getByRole("button", { name: "Replier la colonne" }).click();
  await page.waitForTimeout(200);
  const rail = page.locator('[data-col="offer"].rail');
  const railBox = await rail.boundingBox();
  check("repli : colonne de 44 px, étiquette verticale, compteur", Math.round(railBox.width) === 44 && await rail.locator(".rail-label").evaluate((el) => getComputedStyle(el).writingMode) === "vertical-rl" && await count(page, "offer") === "0");
  check("repli : le focus passe à l'étiquette", await page.evaluate(() => document.activeElement?.classList.contains("rail-btn")));
  check("repli : pas de défilement horizontal", await noOverflowX(page));
  await grab(page, page.locator(`.card[data-id="${id}"]`));
  await over(page, "offer", 200);
  await page.waitForTimeout(200);
  check("repli : la colonne repliée s'éclaire sous la carte", await rail.evaluate((el) => el.classList.contains("dragover")));
  await page.mouse.up();
  await page.waitForTimeout(300);
  check("repli : la carte déposée y entre, le compteur le dit", await count(page, "offer") === "1" && await page.locator(`.card[data-id="${id}"]`).count() === 0);
  await rail.locator(".rail-btn").click();
  await page.waitForTimeout(200);
  check("dépli : la colonne revient, avec la carte", await colOf(page, id) === "offer" && await page.evaluate(() => document.activeElement?.classList.contains("col-more")));

  // 7. Clavier : [ et ] déplacent la carte focalisée, qui garde le focus.
  await page.locator(`.card[data-id="${id}"]`).focus();
  await page.keyboard.press("[");
  await page.waitForTimeout(150);
  const afterOne = await colOf(page, id);
  const focusKept = await page.evaluate((id) => document.activeElement?.dataset?.id === id, id);
  await page.keyboard.press("[");
  await page.waitForTimeout(150);
  check("clavier : [ déplace d'une colonne, deux fois de suite (le focus suit la carte)", afterOne === "interview" && focusKept && await colOf(page, id) === "replied", `${afterOne}, focus ${focusKept}, puis ${await colOf(page, id)}`);
  await page.keyboard.press("]");
  await page.waitForTimeout(150);
  check("clavier : ] revient", await colOf(page, id) === "interview");

  // 8. Couloirs par espace : tout sur un tableau, l'emplacement s'ouvre dans le couloir de la carte.
  await page.getByRole("button", { name: /Couloirs/ }).click();
  await page.getByRole("menuitemradio", { name: "Par espace" }).click();
  await page.waitForTimeout(300);
  check("couloirs : pas de défilement horizontal", await noOverflowX(page));
  const laneNames = await page.locator(".board > .lane-head .lane-name").allInnerTexts();
  check("couloirs par espace : Stages, Jobs, Programmes", same(laneNames, ["Stages", "Jobs", "Programmes"]), laneNames.join(", "));
  const aligned = await page.evaluate(() => {
    const tops = [...document.querySelectorAll('.board [role="group"][aria-label$=", Jobs"]')].map((el) => Math.round(el.getBoundingClientRect().top));
    return new Set(tops).size === 1 && tops.length;
  });
  check("couloirs : les cellules d'un couloir sont à la même hauteur dans toutes les colonnes", aligned > 1, `cellules ${aligned}`);
  const job = page.locator('[role="group"][aria-label="Candidaté, Jobs"] .card').first();
  const jobId = await job.getAttribute("data-id");
  await job.scrollIntoViewIfNeeded();
  await grab(page, job);
  await over(page, "replied", 120);
  await page.waitForTimeout(400);
  const laneOfSlot = await page.evaluate(() => document.querySelector(".card-slot[data-open]")?.closest("[role=group]")?.getAttribute("aria-label"));
  const jobSlot = await box(page.locator(".card-slot[data-open] .card"));
  await page.mouse.up();
  await page.waitForTimeout(600);
  check("couloirs : l'emplacement s'ouvre dans le couloir de la carte, même si le pointeur est sur un autre", laneOfSlot === "Réponse, Jobs", String(laneOfSlot));
  check("couloirs : la carte arrive exactement dans l'emplacement", same(jobSlot, await box(page.locator(`.card[data-id="${jobId}"]`))), `${jobSlot} · ${await box(page.locator(`.card[data-id="${jobId}"]`))}`);
  const head = page.locator(".board > .lane-head").nth(1).locator("button");
  await head.click();
  await page.waitForTimeout(150);
  check("couloirs : un couloir se replie et dit où sont ses cartes", await head.getAttribute("aria-expanded") === "false" && await page.locator('[role="group"][aria-label$=", Jobs"]').count() === 0 && /Wishlist \d/.test(await page.locator(".board > .lane-head").nth(1).locator(".lane-sum").innerText()));
  await head.click();
  // En-tête des colonnes en vue quand le tableau défile.
  await page.locator(".boardwrap").evaluate((el) => el.scrollTo(0, 400));
  await page.waitForTimeout(150);
  const stuck = await page.evaluate(() => {
    const wrap = document.querySelector(".boardwrap").getBoundingClientRect();
    const top = document.querySelector('[data-col="saved"] .col-top').getBoundingClientRect();
    return [Math.round(top.top - wrap.top), document.querySelector(".boardwrap").scrollTop];
  });
  check("couloirs : l'en-tête des colonnes reste en vue quand le tableau défile", stuck[0] === 0 && stuck[1] > 0, `écart ${stuck[0]} px, défilé de ${stuck[1]} px`);
  await page.getByRole("button", { name: /Couloirs/ }).click();
  await page.getByRole("menuitemradio", { name: "Par priorité" }).click();
  await page.waitForTimeout(250);
  const tiers = await page.locator(".board > .lane-head .lane-name").allInnerTexts();
  check("couloirs par priorité : paliers de note de l'espace courant", tiers.length >= 2 && tiers[0] === "Excellent", tiers.join(", "));
  await page.close();
}

/* --------------- lâcher sans dépose, emplacement hors de vue --------------- */
{
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  watch(page, "lâcher");
  await open(page);
  const steady = await rects(page);
  // La carte d'Entretien (la mieux notée) au-dessus de Candidaté : l'emplacement s'ouvre en tête, deux cartes descendent.
  await grab(page, page.locator('[data-col="interview"] .card').first());
  await over(page, "applied", 200);
  await page.waitForTimeout(350);
  const pushed = await page.locator('[data-col="applied"] .card[data-id]').first().boundingBox();
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await page.waitForTimeout(40);
  const gliding = await page.locator('[data-col="applied"] .card[data-id]').first().evaluate((el) => el.getAnimations().some((a) => !(a instanceof CSSAnimation) && !(a instanceof CSSTransition)));
  await page.waitForTimeout(500);
  check("Échap au-dessus d'une autre colonne : les cartes poussées glissent à leur place (pas de saut)", pushed.y > steady[Object.keys(steady).find((k) => steady[k][0] === Math.round(pushed.x * 10) / 10)]?.[1] && gliding && same(steady, await rects(page)), `en route : ${gliding}`);
  await page.close();
}
{
  // Fenêtre basse : la colonne Candidaté défile ; la carte la moins bien notée y arrive en queue, hors de vue.
  const page = await browser.newPage({ viewport: { width: 1440, height: 640 } });
  watch(page, "hors de vue");
  await open(page);
  await grab(page, page.locator('[data-col="saved"] .card').first());
  await over(page, "applied", 120);
  await page.waitForTimeout(900);
  const seen = await page.evaluate(() => {
    const slot = document.querySelector('[data-col="applied"] .card-slot[data-open] .card').getBoundingClientRect();
    const cell = document.querySelector('[data-col="applied"] .col-cards');
    const c = cell.getBoundingClientRect();
    return { scrollable: cell.scrollHeight > cell.clientHeight + 1, scrolled: Math.round(cell.scrollTop), inView: slot.top >= c.top - 1 && slot.bottom <= c.bottom + 1 };
  });
  check("emplacement hors de vue : la colonne défile pour le montrer", seen.scrollable && seen.scrolled > 0 && seen.inView, JSON.stringify(seen));
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await page.close();
}

/* ------------------------- mouvement réduit ------------------------- */
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  const page = await ctx.newPage();
  watch(page, "réduit");
  await open(page);
  const card = page.locator('[data-col="applied"] .card').first();
  const id = await card.getAttribute("data-id");
  await grab(page, card);
  await page.waitForTimeout(60);
  const t = await page.evaluate(() => getComputedStyle(document.querySelector(".drag-layer .card.lifted")).transform);
  await over(page, "replied", 200);
  await page.waitForTimeout(60);
  const open1 = await page.locator('[data-col="replied"] .card-slot[data-open]').evaluate((el) => el.getBoundingClientRect().height > 60);
  await page.mouse.up();
  await page.waitForTimeout(60);
  check("mouvement réduit : pas d'inclinaison, emplacement et dépose instantanés", t === "none" && open1 && await colOf(page, id) === "replied" && await page.locator(".drag-layer .card").count() === 0 && await page.locator(`.card[data-id="${id}"]`).evaluate((el) => getComputedStyle(el).opacity) === "1", `transform ${t}`);
  await ctx.close();
}

/* ------------------------------ 390 px ------------------------------ */
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  watch(page, "390");
  await open(page);
  check("390 : pas de défilement horizontal", await noOverflowX(page));
  const widths = await page.evaluate(() => [...document.querySelectorAll(".board .col-k")].map((el) => Math.round(el.getBoundingClientRect().width)));
  check("390 : cinq bandes empilées, à la largeur de la page", new Set(widths).size === 1 && widths.length === 5 && widths[0] >= 270, widths.join(","));
  await page.locator('[data-col="applied"] .col-fold').tap();
  await page.waitForTimeout(200);
  const rail = await page.locator('[data-col="applied"].rail').boundingBox();
  check("390 : une bande se replie en une ligne (étiquette + compteur), cible de 44 px", rail && rail.height >= 44 && rail.height <= 48 && await page.locator('[data-col="applied"] .rail-label').evaluate((el) => getComputedStyle(el).writingMode) === "horizontal-tb", rail && `hauteur ${rail.height}`);
  await page.locator('[data-col="applied"] .rail-btn').tap();
  await page.waitForTimeout(200);
  const targets = await page.evaluate(() => [...document.querySelectorAll(".board .col-tool, .board .rail-btn")].map((el) => { const r = el.getBoundingClientRect(); return Math.min(r.width, r.height); }));
  check("390 : boutons d'en-tête à 44 px", Math.min(...targets) >= 44, `min ${Math.min(...targets)}`);

  // Doigt : faire défiler ne saisit rien ; un appui long saisit.
  const cdp = await ctx.newCDPSession(page);
  const card = page.locator('[data-col="saved"] .card').first();
  const id = await card.getAttribute("data-id");
  const b = await card.boundingBox();
  const touch = (type, x, y) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
  await touch("touchStart", b.x + 80, b.y + 40);
  await touch("touchMove", b.x + 80, b.y + 10);
  await touch("touchMove", b.x + 80, b.y - 40);
  check("390 : glisser le doigt tout de suite ne saisit pas la carte (la page défile)", await page.locator(".drag-layer .card").count() === 0);
  await touch("touchEnd", 0, 0);
  await page.waitForTimeout(300);
  const b2 = await card.boundingBox();
  const atRest390 = await rects(page);
  await touch("touchStart", b2.x + 80, b2.y + 40);
  await page.waitForTimeout(320);
  await touch("touchMove", b2.x + 82, b2.y + 46);
  await page.waitForTimeout(80);
  check("390 : un appui long saisit la carte", await page.locator(".drag-layer .card.lifted").count() === 1);
  check("390 : à la saisie aucune carte ne bouge, les emplacements fermés ne prennent aucune place", same(atRest390, await rects(page)) && await page.locator(".card-slot").first().evaluate((el) => getComputedStyle(el).display !== "none" && el.getBoundingClientRect().height === 0));
  const target = await page.locator('[data-col="applied"]').boundingBox();
  for (let i = 1; i <= 8; i++) await touch("touchMove", b2.x + 82, b2.y + 46 + ((target.y + 60 - b2.y - 46) * i) / 8);
  await page.waitForTimeout(250);
  check("390 : l'emplacement s'ouvre dans la bande survolée", await page.locator('[data-col="applied"] .card-slot[data-open]').count() === 1);
  await touch("touchEnd", 0, 0);
  await page.waitForTimeout(500);
  check("390 : la carte déposée change de colonne", await colOf(page, id) === "applied");
  check("390 : toujours pas de défilement horizontal", await noOverflowX(page));
  await ctx.close();
}

/* --------------------- largeurs intermédiaires --------------------- */
for (const width of [1280, 1100, 768, 600, 320]) {
  const page = await browser.newPage({ viewport: { width, height: 800 } });
  watch(page, String(width));
  await open(page);
  const mode = await page.evaluate(() => getComputedStyle(document.querySelector(".board")).display);
  check(`${width} : pas de défilement horizontal (${mode === "grid" ? "colonnes" : "bandes"})`, await noOverflowX(page));
  await page.close();
}

await browser.close();
console.log(failed === 0 ? "\nTOUT EST VERT" : `\n${failed} ÉCHEC(S)`);
process.exit(failed === 0 ? 0 : 1);
