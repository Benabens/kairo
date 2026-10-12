/**
 * Marques dans la page (spec § 9.3, § 14.3), à l'interface du module : `mark`, `has`,
 * `unmark`, `clear`, `destroy`. Fixture : tests/fixtures/marks.html. Ce qui est DESSINÉ est
 * relu dans la racine fantôme fermée par l'entrée de test du module (`marks.box`) ; ce que
 * la PAGE voit et reçoit est relu dans la page elle-même, comme le ferait le site.
 */
import type { Page } from "@playwright/test";
import { expect, test, type Kit } from "../support/kit";

interface Rect { x: number; y: number; width: number; height: number }
interface Band { from: number; to: number; color: string; dashed: boolean }
interface Box {
  rect: Rect; bands: Band[]; radius: string;
  label: { text: string; rect: Rect; fontSize: number; color: string; background: string; border: string; transform: string } | null;
  tick: { rect: Rect; color: string; background: string; border: string } | null;
  tip: { text: string; rect: Rect; fontSize: number; color: string; background: string; border: string } | null;
}

const box = (kit: Kit, key: string) => kit.call<Box | null>("marks.box", key);
const anchor = (kit: Kit, selector: string) => kit.call<Rect>("marks.anchor", selector);
const formHtml = (page: Page) => page.evaluate(() => document.getElementById("application-form")!.outerHTML);

/** Luminance relative et contraste WCAG 2.1 d'une couleur calculée (`rgb(r, g, b)`). */
function luminance(color: string): number {
  const m = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(color);
  if (!m) throw new Error(`couleur non opaque ou illisible : ${color}`);
  const [r, g, b] = m.slice(1).map((v) => { const c = Number(v) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
const ratio = (l1: number, l2: number): number => (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
const contrast = (a: string, b: string): number => ratio(luminance(a), luminance(b));
const thickness = (b: Box): number => Math.max(0, ...b.bands.map((x) => x.to));
/** Ce qui distingue une marque SANS la couleur : épaisseur, tirets, étiquette, coche. */
const shape = (b: Box) => ({ thickness: thickness(b), dashed: b.bands.some((x) => x.dashed), label: b.label?.text ?? null, tick: b.tick !== null });

/**
 * La boîte recouvre l'ancre, à 2 px près sur chaque bord (spec § 14.3). Le calque réagit à un
 * événement du navigateur (défilement, redimensionnement) : il a jusqu'à l'image suivante.
 */
async function expectOnAnchor(kit: Kit, key: string, selector: string): Promise<void> {
  await expect(async () => {
    const [b, a] = [await box(kit, key), await anchor(kit, selector)];
    expect(b, `la marque de « ${key} » est dessinée`).not.toBeNull();
    for (const [got, want] of [[b!.rect.x, a.x], [b!.rect.y, a.y], [b!.rect.x + b!.rect.width, a.x + a.width], [b!.rect.y + b!.rect.height, a.y + a.height]] as const) {
      expect(Math.abs(got - want), `boîte ${JSON.stringify(b!.rect)} / ancre ${JSON.stringify(a)}`).toBeLessThanOrEqual(2);
    }
  }).toPass({ timeout: 1500 });
}

test.beforeEach(async ({ kit }) => {
  await kit.open("marks.html");
});

test.afterEach(async ({ kit }) => {
  // Spec § 9.3 : des observateurs, jamais `requestAnimationFrame` (inerte dans un onglet caché) ni réveil périodique.
  expect(await kit.call("marks.banned")).toEqual({ requestAnimationFrame: 0, setInterval: 0 });
});

test("un calque, pas une retouche : un seul hôte sous <html>, racine fermée, formulaire intact", async ({ kit, page }) => {
  const before = await formHtml(page);
  const extent = () => page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.scrollHeight]);
  const size = await extent();

  expect(await kit.call("marks.mark", "first_name", "#first_name", "sure")).toBe(true);
  expect(await kit.call("marks.mark", "school", "#school", "check")).toBe(true);
  expect(await kit.call("marks.mark", "why", "#why", "reviewed")).toBe(true);
  expect(await kit.call("marks.mark", "corner", "#corner", "failed")).toBe(true);
  await expectOnAnchor(kit, "first_name", "#first_name");
  await expectOnAnchor(kit, "school", "#school");

  // La page ne voit qu'un élément de plus, hors du formulaire, et ne peut pas l'ouvrir.
  const seen = await page.evaluate(() => {
    const extra = [...document.documentElement.children].filter((el) => el !== document.head && el !== document.body);
    return { count: extra.length, inForm: extra.some((el) => el.closest("form") !== null), open: extra.map((el) => el.shadowRoot !== null), light: extra.map((el) => el.childNodes.length) };
  });
  expect(seen).toEqual({ count: 1, inForm: false, open: [false], light: [0] });
  expect(await kit.call("marks.host")).toMatchObject({ parent: "html", connected: true });

  // Rien n'a été ajouté aux éléments du formulaire, ni à l'étendue de la page — quoi que le calque dessine, et où.
  expect(await formHtml(page)).toBe(before);
  expect(await extent()).toEqual(size);
  await kit.call("marks.strayBox");
  expect(await extent()).toEqual(size);
  await kit.call("marks.clear");
  expect(await formHtml(page)).toBe(before);
  expect(await kit.call("marks.count")).toBe(0);
});

test("la marque suit le défilement d'un conteneur interne, et celui de la fenêtre", async ({ kit, page }) => {
  await kit.call("marks.mark", "inner", "#inner", "check");
  await kit.call("marks.mark", "why", "#why", "sure");
  await page.locator("#scroller").evaluate((el) => { el.scrollTop = 110; });
  await expectOnAnchor(kit, "inner", "#inner");
  await page.mouse.move(640, 400);
  await page.mouse.wheel(0, 260);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(260);
  await expectOnAnchor(kit, "inner", "#inner");
  await expectOnAnchor(kit, "why", "#why");
});

test("la marque suit le redimensionnement de la fenêtre", async ({ kit, page }) => {
  await kit.call("marks.mark", "school", "#school", "check");
  await kit.call("marks.mark", "corner", "#corner", "sure");
  const before = await anchor(kit, "#school");
  await page.setViewportSize({ width: 1000, height: 700 });
  // La colonne est centrée : le champ se déplace sans changer de taille.
  expect((await anchor(kit, "#school")).x).not.toBe(before.x);
  await expectOnAnchor(kit, "school", "#school");
  await expectOnAnchor(kit, "corner", "#corner");
  await page.setViewportSize({ width: 390, height: 844 });
  await expectOnAnchor(kit, "school", "#school");
  await expectOnAnchor(kit, "corner", "#corner");
});

test("la marque suit une ancre qui change de taille, et ce qui se déplace autour d'elle", async ({ kit, page }) => {
  await kit.call("marks.mark", "why", "#why", "check");
  await kit.call("marks.mark", "teams", "#teams", "sure");
  await kit.call("marks.mark", "last", "#last", "sure");
  // Une zone de texte que Ben agrandit par sa poignée.
  const grip = await anchor(kit, "#why");
  await page.mouse.move(grip.x + grip.width - 4, grip.y + grip.height - 4);
  await page.mouse.down();
  await page.mouse.move(grip.x + grip.width - 4, grip.y + grip.height + 90, { steps: 4 });
  await page.mouse.up();
  expect((await anchor(kit, "#why")).height).toBeGreaterThan(grip.height + 60);
  await expectOnAnchor(kit, "why", "#why");
  await expectOnAnchor(kit, "last", "#last");
  // Une liste qui gagne des pastilles passe sur plusieurs lignes : elle grandit, la suite descend.
  const low = await anchor(kit, "#teams");
  await page.evaluate(() => (window as any).__addPills(9));
  expect((await anchor(kit, "#teams")).height).toBeGreaterThan(low.height + 20);
  await expectOnAnchor(kit, "teams", "#teams");
  await expectOnAnchor(kit, "last", "#last");
  // Une règle de style arrive en retard (feuille, police) : la mise en page change sans aucune mutation du DOM.
  const late = await anchor(kit, "#last");
  await page.evaluate(() => { document.styleSheets[0]!.insertRule("#why { height: 260px !important }"); });
  expect((await anchor(kit, "#last")).y).toBeGreaterThan(late.y + 20);
  await expectOnAnchor(kit, "why", "#why");
  await expectOnAnchor(kit, "last", "#last");
});

test("la marque suit un re-rendu : nœud de l'ancre remplacé, contenu inséré au-dessus", async ({ kit, page }) => {
  const before = await formHtml(page);
  await kit.call("marks.mark", "swap", "#swap", "check");
  await kit.call("marks.mark", "inner", "#inner", "sure");
  // Le composant est remonté : même champ, AUTRE nœud. L'ancienne ancre a quitté le document.
  await page.evaluate(() => (window as any).__rerender());
  await expectOnAnchor(kit, "swap", "#swap");
  expect(await kit.call("marks.has", "swap")).toBe(true);
  // Un message apparaît au-dessus d'un champ, dans un conteneur de hauteur fixe : rien ne change de taille.
  await page.locator("#scroller").evaluate((el) => {
    el.scrollTop = 110;
    const note = document.createElement("p");
    note.textContent = "This field is required.";
    el.querySelector(".field")!.before(note);
  });
  await expectOnAnchor(kit, "inner", "#inner");
  await page.evaluate(() => document.querySelector("#scroller p")!.remove());
  await expectOnAnchor(kit, "inner", "#inner");
  // Le nouveau nœud n'a rien reçu non plus.
  expect(await formHtml(page)).toBe(before);
});

test("apparence par état : fin et neutre, épais en deux tons + étiquette, coche, jamais la couleur seule", async ({ kit }) => {
  await kit.call("marks.mark", "sure", "#first_name", "sure");
  await kit.call("marks.mark", "check", "#school", "check");
  await kit.call("marks.mark", "reviewed", "#why", "reviewed");
  await kit.call("marks.mark", "failed", "#teams", "failed");
  const [sure, check, reviewed, failed] = [await box(kit, "sure"), await box(kit, "check"), await box(kit, "reviewed"), await box(kit, "failed")] as [Box, Box, Box, Box];

  // Sûr : liseré fin, sans étiquette ni coche.
  expect(thickness(sure)).toBeGreaterThanOrEqual(1);
  expect(thickness(sure)).toBeLessThanOrEqual(2);
  expect(shape(sure)).toMatchObject({ dashed: false, label: null, tick: false });
  // À vérifier : la marque la plus forte de la page — épaisse, deux tons, étiquette.
  expect(thickness(check)).toBeGreaterThanOrEqual(2 * thickness(sure));
  expect(thickness(check)).toBeGreaterThanOrEqual(4);
  expect(new Set(check.bands.map((x) => x.color)).size).toBe(2);
  expect(check.label).toMatchObject({ text: "À VÉRIFIER", transform: "none" });
  // Le liseré épouse les coins du champ (6 px dans la fixture).
  expect(check.radius).toBe("6px");
  // Relu : le liseré d'un sûr, avec une coche.
  expect(reviewed.bands).toEqual(sure.bands);
  expect(shape(reviewed)).toMatchObject({ label: null, tick: true });
  // Écriture ratée : épais, étiquette « À TOI ».
  expect(thickness(failed)).toBeGreaterThanOrEqual(4);
  expect(failed.label).toMatchObject({ text: "À TOI", transform: "none" });
  expect(failed.tick).toBeNull();

  // L'état ne repose jamais sur la seule couleur : sans elle, les quatre restent distincts deux à deux.
  const shapes = [sure, check, reviewed, failed].map((b) => JSON.stringify(shape(b)));
  expect(new Set(shapes).size).toBe(4);
  // Et un même champ change d'apparence avec son état, sans seconde boîte.
  await kit.call("marks.mark", "check", "#school", "reviewed");
  expect(shape((await box(kit, "check"))!)).toEqual(shape(reviewed));
  expect(await kit.call("marks.count")).toBe(4);
});

const overlap = (a: Rect, b: Rect): boolean => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
/** Écart entre deux rectangles disjoints (0 : ils se touchent). */
const gap = (a: Rect, b: Rect): number =>
  Math.max(a.x - (b.x + b.width), b.x - (a.x + a.width), a.y - (b.y + b.height), b.y - (a.y + a.height), 0);

test("l'étiquette est accrochée au bord du champ, hors de la zone de saisie, et reste dans la fenêtre", async ({ kit, page }) => {
  const cases = [["school", "#school", "check"], ["teams", "#teams", "failed"], ["why", "#why", "reviewed"], ["consent", "#consent-label", "check"], ["corner", "#corner", "check"], ["sliver", "#sliver", "failed"]] as const;
  for (const [key, selector, state] of cases) await kit.call("marks.mark", key, selector, state);
  const check = async (): Promise<void> => {
    const width = await page.evaluate(() => document.documentElement.clientWidth);
    for (const [key, selector] of cases) {
      const [b, a] = [(await box(kit, key))!, await anchor(kit, selector)];
      const label = (b.label ?? b.tick)!.rect;
      expect(overlap(label, a), `${key} : l'étiquette ne recouvre pas le champ`).toBe(false);
      expect(gap(label, a), `${key} : l'étiquette touche le liseré`).toBeLessThanOrEqual(thickness(b));
      expect(label.x, `${key} : bord gauche`).toBeGreaterThanOrEqual(0);
      expect(label.x + label.width, `${key} : bord droit`).toBeLessThanOrEqual(width);
      expect(label.y, `${key} : bord haut`).toBeGreaterThanOrEqual(0);
    }
  };
  await check();
  // Fenêtre étroite : les champs touchent presque les deux bords.
  await page.setViewportSize({ width: 390, height: 844 });
  await expectOnAnchor(kit, "school", "#school");
  await check();
});

test("le calque ne reçoit aucun clic : la page reçoit exactement ce qu'elle recevait sans marques", async ({ kit, page }) => {
  const hit = (p: { x: number; y: number }) => page.evaluate(({ x, y }) => { const el = document.elementFromPoint(x, y)!; return el.id || el.localName; }, p);
  const clicks = () => page.evaluate(() => (window as any).__clicks.splice(0));
  const center = (r: Rect) => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 });

  // Les points visés, relevés avec les marques puis rejoués sans elles.
  await kit.call("marks.mark", "school", "#school", "check");
  await kit.call("marks.mark", "why", "#why", "reviewed");
  const school = (await box(kit, "school"))!;
  const points = [center(school.label!.rect), center((await box(kit, "why"))!.tick!.rect), { x: school.rect.x + 40, y: school.rect.y - 2 }, center(school.rect)];
  const withMarks = [];
  for (const p of points) {
    const under = await hit(p);
    await page.mouse.click(p.x, p.y);
    withMarks.push({ under, clicks: await clicks() });
  }
  expect(withMarks.map((w) => w.under)).not.toContain("kairo-marks");
  expect(withMarks.every((w) => w.clicks.length > 0 && w.clicks[0].trusted)).toBe(true);
  expect(await kit.call("marks.offenders")).toEqual([]);

  await kit.call("marks.clear");
  const without = [];
  for (const p of points) {
    const under = await hit(p);
    await page.mouse.click(p.x, p.y);
    without.push({ under, clicks: await clicks() });
  }
  expect(withMarks).toEqual(without);

  // Un champ marqué se clique et se remplit comme avant.
  await kit.call("marks.mark", "first_name", "#first_name", "check");
  await page.locator("#first_name").click();
  await page.keyboard.type(" Lovelace");
  await expect(page.locator("#first_name")).toHaveValue("Ada Lovelace");
});

test("jamais de marque sur un contrôle invisible, hors page, le bouton final ou un captcha", async ({ kit, page }) => {
  const refused = [
    ["ghost", "#ghost"], // display: none
    ["honeypot", "#website_url"], // rangé à -9999 px
    ["final", "#submit_app"], ["final-input", "#submit_input"],
    ["captcha", "#g-recaptcha-response"], ["captcha-box", "#captcha-box"], ["around-captcha", "#wraps-captcha"],
    ["form", "#application-form"], // une ancre qui engloberait le bouton final
  ] as const;
  for (const [key, selector] of refused) {
    expect(await kit.call("marks.mark", key, selector, "check"), selector).toBe(false);
    expect(await kit.call("marks.has", key), selector).toBe(false);
    expect(await box(kit, key), selector).toBeNull();
  }
  expect(await kit.call("marks.count")).toBe(0);
  // Une zone de dépôt contient un bouton « Attach » qui n'envoie rien : elle se marque.
  await page.evaluate(() => { document.querySelector("#teams")!.insertAdjacentHTML("beforeend", '<button type="button" id="attach">Attach</button>'); });
  expect(await kit.call("marks.mark", "teams", "#teams", "sure")).toBe(true);
});

test("une ancre qui devient invisible perd sa boîte, et la retrouve en revenant", async ({ kit, page }) => {
  expect(await kit.call("marks.mark", "school", "#school", "check")).toBe(true);
  const hide = (css: string) => page.evaluate((style) => { (document.querySelector("#school") as HTMLElement).style.cssText = style; }, css);
  for (const css of ["display: none", "visibility: hidden", "opacity: 0", "position: absolute; left: -9999px"]) {
    await hide(css);
    expect(await kit.call("marks.has", "school"), css).toBe(false);
    await expect.poll(() => box(kit, "school"), css).toBeNull();
    await hide("");
    expect(await kit.call("marks.has", "school"), css).toBe(true);
    await expectOnAnchor(kit, "school", "#school");
  }
  // Le champ quitte la page pour de bon (étape suivante d'un formulaire) : plus de boîte, rien ne casse.
  await page.evaluate(() => document.querySelector("#school")!.closest(".field")!.remove());
  expect(await kit.call("marks.has", "school")).toBe(false);
  await expect.poll(() => box(kit, "school")).toBeNull();
});

/** Le geste de la page et la question du copilote dans la MÊME tâche : aucune réparation n'a pu passer entre les deux. */
const hasRightAfter = (kit: Kit, gesture: string) =>
  kit.evaluate<boolean>(`(() => { const host = document.querySelector("kairo-marks"); ${gesture}; return __kairo.marks.has("school"); })()`);

for (const [what, gesture] of [
  ["retire l'hôte", "host.remove()"],
  ["déplace l'hôte dans le formulaire", 'document.getElementById("application-form").append(host)'],
  ["masque l'hôte", 'host.style.setProperty("display", "none", "important")'],
  ["efface le style de l'hôte", 'host.setAttribute("style", "")'],
] as const) {
  test(`\`has\` dit vrai : la page ${what} → faux à l'instant, puis le calque se répare seul`, async ({ kit, page }) => {
    const before = await formHtml(page);
    await kit.call("marks.mark", "school", "#school", "check");
    expect(await kit.call("marks.has", "school")).toBe(true);
    expect(await hasRightAfter(kit, gesture)).toBe(false);
    // La mutation elle-même réveille le calque : à la tâche suivante il est revenu sous <html>, à sa place.
    expect(await kit.call("marks.has", "school")).toBe(true);
    expect(await kit.call("marks.host")).toMatchObject({ parent: "html", connected: true });
    await expectOnAnchor(kit, "school", "#school");
    expect(await page.evaluate(() => document.querySelectorAll("kairo-marks").length)).toBe(1);
    expect(await formHtml(page)).toBe(before);
  });
}

test("une page qui retire le calque à chaque fois : pas de bras de fer, `has` dit faux, l'onglet reste vivant", async ({ kit, page }) => {
  await kit.call("marks.mark", "school", "#school", "check");
  // Deux observateurs qui se répondent sans fin gèleraient l'onglet : le calque renonce.
  await page.evaluate(() => {
    new MutationObserver(() => document.querySelector("kairo-marks")?.remove()).observe(document.documentElement, { childList: true });
    document.querySelector("kairo-marks")!.remove();
  });
  expect(await page.evaluate(() => 1 + 1)).toBe(2);
  expect(await kit.call("marks.has", "school")).toBe(false);
  expect(await box(kit, "school")).toBeNull();
  // Poser une marque la remet en place à cet instant ; la page la retire aussitôt, et `has` le dit.
  await kit.call("marks.mark", "first_name", "#first_name", "check");
  expect(await kit.call("marks.has", "first_name")).toBe(false);
  expect(await page.evaluate(() => 1 + 1)).toBe(2);
});

test("champ choisi : un vrai clic ou une entrée au clavier le signale, un geste synthétique non", async ({ kit, page }) => {
  await kit.call("marks.mark", "school", "#school", "check");
  await kit.call("marks.mark", "why", "#why", "sure");
  await kit.call("marks.mark", "teams", "#teams", "failed");
  const chosen = () => kit.call<string[]>("marks.chosen");

  // Un vrai clic de Ben dans le champ — ou sur ce qu'il contient.
  await page.locator("#school").click();
  expect(await chosen()).toEqual(["school"]);
  await page.locator("#teams .pill").click();
  expect(await chosen()).toEqual(["school", "teams"]);
  // Hors d'un champ marqué : rien.
  await page.locator('label[for="first_name"]').click();
  await page.locator("#first_name").click();
  expect(await chosen()).toEqual(["school", "teams"]);
  // Au clavier : Tab depuis le champ précédent, puis retour.
  await page.keyboard.press("Tab");
  expect(await page.evaluate(() => document.activeElement!.id)).toBe("school");
  expect(await chosen()).toEqual(["school", "teams", "school"]);
  await page.keyboard.press("Tab");
  await page.keyboard.press("Shift+Tab");
  expect(await chosen()).toEqual(["school", "teams", "school", "why", "school"]);

  // Rien de tout ça n'est « de confiance » : gestes du copilote (monde isolé) ou scripts de la page.
  const before = await chosen();
  const synthetic = `{
    const el = document.querySelector("#why");
    el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, composed: true }));
    el.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })); el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    el.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true }));
    el.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    document.querySelector("#teams").focus();
    el.focus();
  }`;
  await kit.evaluate(synthetic);
  await page.evaluate(synthetic);
  expect(await page.evaluate(() => document.activeElement!.id)).toBe("why");
  expect(await chosen()).toEqual(before);

  // Regarder n'est pas valider : l'état de la marque n'a pas bougé.
  expect((await box(kit, "school"))!.label!.text).toBe("À VÉRIFIER");
  expect(shape((await box(kit, "why"))!)).toMatchObject({ label: null, tick: false });
});

test("bulle de « À VÉRIFIER » : au survol ou au focus du champ, sans capter de clic ni masquer la valeur", async ({ kit, page }) => {
  await kit.call("marks.mark", "school", "#school", "check");
  await kit.call("marks.mark", "why", "#why", "sure");
  await kit.call("marks.mark", "teams", "#teams", "failed");
  const tip = async (key: string) => (await box(kit, key))!.tip;
  expect(await tip("school")).toBeNull();

  await page.locator("#school").hover();
  await expect.poll(() => tip("school")).not.toBeNull();
  const shown = (await tip("school"))!;
  expect(shown.text).toBe("Proposé par Kairo, pas encore relu. Clique pour voir d'où ça vient.");
  expect(shown.fontSize).toBeGreaterThanOrEqual(11);
  expect(contrast(shown.color, shown.background)).toBeGreaterThanOrEqual(4.5);
  // Hors du champ, dans la fenêtre, et transparente aux clics.
  expect(overlap(shown.rect, await anchor(kit, "#school"))).toBe(false);
  expect(shown.rect.x).toBeGreaterThanOrEqual(0);
  expect(shown.rect.x + shown.rect.width).toBeLessThanOrEqual(await page.evaluate(() => document.documentElement.clientWidth));
  expect(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)!.localName, { x: shown.rect.x + shown.rect.width / 2, y: shown.rect.y + shown.rect.height / 2 })).not.toBe("kairo-marks");
  expect(await kit.call("marks.offenders")).toEqual([]);

  // Elle part avec le pointeur ; les autres états n'en ont pas.
  await page.locator("#why").hover();
  await expect.poll(() => tip("school")).toBeNull();
  expect(await tip("why")).toBeNull();
  await page.locator("#teams").hover();
  expect(await tip("teams")).toBeNull();

  // Au focus (clavier ou clic), tant que le champ l'a.
  await page.locator("#first_name").focus();
  await page.keyboard.press("Tab");
  await expect.poll(() => tip("school")).not.toBeNull();
  await page.keyboard.press("Tab");
  await expect.poll(() => tip("school")).toBeNull();

  // Relu pendant le survol : la bulle part avec l'étiquette.
  await page.locator("#school").hover();
  await expect.poll(() => tip("school")).not.toBeNull();
  await kit.call("marks.mark", "school", "#school", "reviewed");
  expect(await tip("school")).toBeNull();
});

test("`clear` retire toutes les boîtes ; `destroy` retire aussi l'hôte, les écouteurs et les observateurs", async ({ kit, page }) => {
  const before = await formHtml(page);
  for (const [key, selector, state] of [["a", "#first_name", "sure"], ["b", "#school", "check"], ["c", "#why", "reviewed"], ["d", "#teams", "failed"]] as const) {
    await kit.call("marks.mark", key, selector, state);
  }
  expect(await kit.call("marks.count")).toBe(4);
  await kit.call("marks.unmark", "a");
  expect(await kit.call("marks.count")).toBe(3);
  expect(await kit.call("marks.has", "a")).toBe(false);
  expect(await kit.call("marks.has", "b")).toBe(true);

  // À la confirmation de l'envoi : plus aucune marque, et le calque resservira.
  await kit.call("marks.clear");
  expect(await kit.call("marks.count")).toBe(0);
  expect(await kit.call("marks.has", "b")).toBe(false);
  expect(await kit.call("marks.mark", "b", "#school", "check")).toBe(true);
  await expectOnAnchor(kit, "b", "#school");

  expect(await kit.call<{ listeners: number }>("marks.live")).not.toEqual({ listeners: 0, observers: 0 });
  await kit.call("marks.destroy");
  expect(await page.evaluate(() => document.querySelectorAll("kairo-marks").length)).toBe(0);
  expect(await formHtml(page)).toBe(before);
  expect(await kit.call("marks.live")).toEqual({ listeners: 0, observers: 0 });
  // Plus rien n'écoute : ni clic, ni défilement, ni changement de la page ne réveille quoi que ce soit.
  const [chosen, reads] = [await kit.call("marks.chosen"), await kit.call("marks.reads")];
  await page.locator("#school").click();
  await page.mouse.wheel(0, 200);
  await page.evaluate(() => { (window as any).__addPills(3); (window as any).__rerender(); });
  await page.setViewportSize({ width: 900, height: 700 });
  await page.waitForTimeout(100);
  expect(await kit.call("marks.chosen")).toEqual(chosen);
  expect(await kit.call("marks.reads")).toBe(reads);
  expect(await page.evaluate(() => document.querySelectorAll("kairo-marks").length)).toBe(0);
});

test("lisible par tous : liseré ≥ 3:1 sur tout fond, étiquette ≥ 11 px et ≥ 4,5:1, aucune animation, rien dans l'ordre de tabulation", async ({ kit, page }) => {
  const states = [["sure", "#first_name", "sure"], ["check", "#school", "check"], ["reviewed", "#why", "reviewed"], ["failed", "#teams", "failed"]] as const;
  for (const [key, selector, state] of states) await kit.call("marks.mark", key, selector, state);
  await page.locator("#school").hover();
  await expect.poll(async () => (await box(kit, "check"))!.tip).not.toBeNull();

  /**
   * La preuve vaut pour un fond clair, sombre ou une image : quelle que soit la luminance du pixel
   * voisin, l'un des tons fait au moins 3:1 contre lui. Balayage de toute l'échelle, pas de 1/2000.
   */
  const worst = (tones: string[]): number => {
    let min = Infinity;
    for (let i = 0; i <= 2000; i += 1) min = Math.min(min, Math.max(...tones.map((t) => ratio(luminance(t), i / 2000))));
    return min;
  };
  for (const [key] of states) {
    const b = (await box(kit, key))!;
    expect(worst([...new Set(b.bands.map((x) => x.color))]), `liseré « ${key} »`).toBeGreaterThanOrEqual(3);
    // Chaque ton occupe au moins 1 px : assez pour être vu.
    for (const band of b.bands) expect(band.to - band.from, `bande ${band.color} de « ${key} »`).toBeGreaterThanOrEqual(1);
    // Les plaques (étiquette, coche, bulle) : texte lisible sur la plaque, plaque visible sur tout fond.
    for (const plate of [b.label, b.tick, b.tip]) {
      if (!plate) continue;
      expect(contrast(plate.color, plate.background), `texte de « ${key} »`).toBeGreaterThanOrEqual(4.5);
      expect(worst([plate.background, plate.border]), `plaque de « ${key} »`).toBeGreaterThanOrEqual(3);
    }
    if (b.label) expect(b.label.fontSize, `étiquette « ${key} »`).toBeGreaterThanOrEqual(11);
  }
  // Aucune animation ni transition, aucun élément focalisable, bulle ouverte comprise.
  expect(await kit.call("marks.offenders")).toEqual([]);
  expect(await kit.call("marks.host")).toMatchObject({ ariaHidden: "true", tabIndex: -1 });

  // Le clavier parcourt la page comme si le calque n'existait pas.
  const walk = async (): Promise<string[]> => {
    await page.locator("#corner").focus();
    const seen: string[] = [];
    for (let i = 0; i < 16; i += 1) {
      await page.keyboard.press("Tab");
      seen.push(await page.evaluate(() => document.activeElement!.id || document.activeElement!.localName));
    }
    return seen;
  };
  const withMarks = await walk();
  expect(withMarks).not.toContain("kairo-marks");
  await kit.call("marks.clear");
  expect(withMarks).toEqual(await walk());
});

test("le bouton final n'est jamais recouvert, et garde ses écouteurs, son état et son style", async ({ kit, page }) => {
  // Bouton collé en bas à droite de la fenêtre : les champs défilent dessous.
  await page.setViewportSize({ width: 700, height: 600 });
  await page.evaluate(() => document.body.classList.add("sticky"));
  const button = page.locator("#submit_app");
  const look = () => page.evaluate(() => {
    const b = document.getElementById("submit_app") as HTMLButtonElement;
    const cs = getComputedStyle(b);
    return { html: b.outerHTML, disabled: b.disabled, style: [...cs].map((p) => `${p}:${cs.getPropertyValue(p)}`).join(";") };
  });
  /** Amène le haut du champ à `offset` px du haut du bouton, puis photographie le bouton. */
  const under = async (selector: string, offset: number): Promise<Buffer> => {
    await page.evaluate(({ selector, offset }) => {
      const field = document.querySelector(selector)!.getBoundingClientRect();
      const b = document.getElementById("submit_app")!.getBoundingClientRect();
      window.scrollBy(0, field.top - b.top - offset);
    }, { selector, offset });
    await page.mouse.move(5, 5);
    return button.screenshot();
  };
  const positions = [["#swap", 14], ["#swap", -30], ["#swap", -52], ["#last", 20], ["#last", -30], ["#auth-group", 10]] as const;
  // Même focus avec et sans marques : seul le calque peut faire une différence.
  const focusSwap = () => page.evaluate(() => document.getElementById("swap")!.focus({ preventScroll: true }));
  await focusSwap();
  const bare: Buffer[] = [];
  for (const [selector, offset] of positions) bare.push(await under(selector, offset));
  const before = await look();

  await page.evaluate(() => window.scrollTo(0, 0));
  await kit.call("marks.mark", "swap", "#swap", "check");
  await kit.call("marks.mark", "last", "#last", "reviewed");
  await kit.call("marks.mark", "auth", "#auth-group", "failed");
  await focusSwap(); // bulle ouverte : elle aussi passe sous le bouton
  for (const [i, [selector, offset]] of positions.entries()) {
    const shot = await under(selector, offset);
    expect(await page.evaluate(() => window.scrollY), "la page a bien défilé").toBeGreaterThan(0);
    expect(shot.equals(bare[i]!), `bouton intact, ${selector} à ${offset} px`).toBe(true);
  }
  // Les marques sont toujours là, autour du bouton.
  expect((await box(kit, "swap"))!.tip).not.toBeNull();
  await expectOnAnchor(kit, "auth", "#auth-group");

  // Même balise, même état, même style calculé ; le calque ne lui a rien envoyé.
  expect(await look()).toEqual(before);
  expect(await page.evaluate(() => (window as any).__final)).toEqual([]);
  // Il réagit au survol et au clic de Ben comme avant, même avec une marque dessous.
  await button.hover();
  await expect(button).toHaveCSS("background-color", "rgb(52, 56, 68)");
  await button.click();
  const got = await page.evaluate(() => (window as any).__final as { type: string; trusted: boolean }[]);
  expect(got.filter((e) => e.trusted).map((e) => e.type)).toEqual(expect.arrayContaining(["pointerdown", "mousedown", "mouseup", "click", "submit"]));
});

test("un champ sorti de la vue de son conteneur : sa marque ne déborde pas sur le reste de la page", async ({ kit, page }) => {
  const scroller = page.locator("#scroller");
  const frame = (await scroller.boundingBox())!;
  /** Les bandes de page juste au-dessus et juste au-dessous du conteneur, là où rien de lui ne doit apparaître. */
  const around = async (): Promise<Buffer[]> => [
    await page.screenshot({ clip: { x: 0, y: frame.y - 70, width: 1280, height: 70 } }),
    await page.screenshot({ clip: { x: 0, y: frame.y + frame.height, width: 1280, height: 70 } }),
  ];
  const inside = () => page.screenshot({ clip: { x: frame.x, y: frame.y, width: frame.width, height: frame.height } });
  const at = (top: number) => scroller.evaluate((el, y) => { el.scrollTop = y; }, top);

  const bare: Record<number, Buffer[]> = {};
  for (const top of [0, 110, 260]) { await at(top); bare[top] = [...(await around()), await inside()]; }

  // Le champ est sous le bord bas du conteneur : marqué (il est dans la page), mais rien ne dépasse.
  await at(0);
  expect(await kit.call("marks.mark", "inner", "#inner", "check")).toBe(true);
  expect(await kit.call("marks.has", "inner")).toBe(true);
  expect((await around()).map((shot, i) => shot.equals(bare[0]![i]!))).toEqual([true, true]);
  // Dans la vue : la marque entière, à sa place.
  await at(110);
  await expectOnAnchor(kit, "inner", "#inner");
  expect((await inside()).equals(bare[110]![2]!)).toBe(false);
  expect((await around()).map((shot, i) => shot.equals(bare[110]![i]!))).toEqual([true, true]);
  // Passé au-dessus du bord haut : plus rien, ni dedans ni dehors.
  await at(260);
  await expect.poll(async () => (await inside()).equals(bare[260]![2]!)).toBe(true);
  expect((await around()).map((shot, i) => shot.equals(bare[260]![i]!))).toEqual([true, true]);
  expect(await kit.call("marks.has", "inner")).toBe(true);
});

test("positionnement regroupé : vingt causes dans une tâche coûtent un passage, et le calque ne se relance pas lui-même", async ({ kit, page }) => {
  for (const [key, selector] of [["a", "#first_name"], ["b", "#school"], ["c", "#inner"]] as const) await kit.call("marks.mark", key, selector, "check");
  const reads = () => kit.call<number>("marks.reads");
  /** Mesures d'ancre déclenchées par un geste de la page, une fois tout retombé. */
  const cost = async (gesture: () => Promise<unknown>): Promise<number> => {
    await page.waitForTimeout(120);
    const before = await reads();
    await gesture();
    await page.waitForTimeout(120);
    return (await reads()) - before;
  };

  // Au repos : aucun passage. Les écritures du calque (racine fantôme) ne réveillent pas ses propres observateurs.
  expect(await cost(() => page.waitForTimeout(300))).toBe(0);

  const once = await cost(() => page.evaluate(() => { document.body.setAttribute("data-step", "1"); }));
  expect(once).toBeGreaterThan(0);
  const burst = await cost(() => page.evaluate(() => {
    const scroller = document.getElementById("scroller")!;
    for (let i = 0; i < 20; i += 1) {
      document.body.setAttribute("data-step", String(i));
      scroller.setAttribute("data-step", String(i));
      window.dispatchEvent(new Event("resize"));
      document.dispatchEvent(new Event("scroll"));
      scroller.dispatchEvent(new Event("scroll"));
    }
  }));
  expect(burst).toBe(once);

  // Poser une marque n'attend aucune image : dans la tâche même, elle est à sa place (onglet caché compris).
  const [drawn, wanted, label] = await kit.evaluate<[Rect, Rect, string]>(`(() => {
    const ok = __kairo.marks.mark("sync", "#why", "check");
    const b = __kairo.marks.box("sync");
    return [b.rect, __kairo.marks.anchor("#why"), ok && b.label.text];
  })()`);
  expect(drawn).toEqual(wanted);
  expect(label).toBe("À VÉRIFIER");
});

test("sous une politique de sécurité stricte (ni style ni script en ligne), la marque se dessine quand même", async ({ kit, page }) => {
  await kit.open("marks-csp.html");
  await page.evaluate(() => { document.addEventListener("securitypolicyviolation", (e) => { ((window as any).__blocked ??= []).push(e.violatedDirective); }); });
  // La politique mord bien : un style en ligne posé comme le ferait une retouche naïve est refusé.
  await page.evaluate(() => { const probe = document.createElement("i"); probe.setAttribute("style", "color: red"); document.body.append(probe); probe.remove(); });
  expect(await page.evaluate(() => (window as any).__blocked)).toEqual(["style-src-attr"]);

  expect(await kit.call("marks.mark", "school", "#school", "check")).toBe(true);
  await expectOnAnchor(kit, "school", "#school");
  const b = (await box(kit, "school"))!;
  expect(thickness(b)).toBeGreaterThanOrEqual(4);
  expect(b.label).toMatchObject({ text: "À VÉRIFIER", fontSize: 11 });
  expect(await kit.call("marks.offenders")).toEqual([]);
  // Rien de ce que fait le calque n'a été bloqué.
  expect(await page.evaluate(() => (window as any).__blocked)).toEqual(["style-src-attr"]);
});

test("la marque rejoint un champ déplacé par une transition ou une animation de la page", async ({ kit, page }) => {
  await kit.call("marks.mark", "school", "#school", "check");
  // Un panneau qui glisse : la classe change au départ, le champ n'arrive qu'à la fin — sans autre mutation.
  await page.addStyleTag({ content: `
    form { transition: transform 160ms linear; }
    form.shifted { transform: translate(90px, 40px); }
    @keyframes drop { from { transform: translateY(-60px); } to { transform: translateY(0); } }
    .field.dropping { animation: drop 160ms linear; }
  ` });
  const start = await anchor(kit, "#school");
  await page.evaluate(() => document.querySelector("form")!.classList.add("shifted"));
  await expect.poll(async () => (await anchor(kit, "#school")).x).toBe(start.x + 90);
  await expectOnAnchor(kit, "school", "#school");
  await page.evaluate(() => document.querySelector("#school")!.closest(".field")!.classList.add("dropping"));
  await page.waitForTimeout(260);
  await expectOnAnchor(kit, "school", "#school");
});

test("en mode contrastes forcés du système, le liseré garde ses deux tons", async ({ kit, page }) => {
  await kit.call("marks.mark", "sure", "#first_name", "sure");
  await kit.call("marks.mark", "check", "#school", "check");
  const normal = [await box(kit, "sure"), await box(kit, "check")].map((b) => b!.bands);
  await page.emulateMedia({ forcedColors: "active" });
  expect([await box(kit, "sure"), await box(kit, "check")].map((b) => b!.bands)).toEqual(normal);
});
