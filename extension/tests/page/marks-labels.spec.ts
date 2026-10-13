/**
 * L'étiquette d'une marque ne recouvre jamais ce que la page montre (test réel du 13/10,
 * point 24 : « À VÉRIFIER » posée sur la fin d'un libellé long, on ne lisait plus la question).
 * À l'interface du module (`mark`, `has`), sur tests/fixtures/marks-labels.html : un libellé long,
 * un texte d'aide sous une liste, deux champs côte à côte. Ce qui est DESSINÉ est relu dans la
 * racine fantôme par l'entrée de test (`marks.box`, `marks.covered`) ; le banc
 * (`bench/marks-labels.spec.ts`) tient la même promesse sur de vrais formulaires.
 */
import type { Page } from "@playwright/test";
import { expect, test, type Kit } from "../support/kit";

interface Rect { x: number; y: number; width: number; height: number }
interface Box { rect: Rect; label: { text: string; rect: Rect } | null }

const FIELDS = ["pronouns", "right", "first", "last", "school"] as const;
const box = (kit: Kit, key: string) => kit.call<Box | null>("marks.box", key);
const anchor = (kit: Kit, key: string) => kit.call<Rect>("marks.anchor", `#${key}`);
const overlap = (a: Rect, b: Rect): boolean => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const covered = async (kit: Kit): Promise<string[]> => (await kit.call<{ key: string; text: string }[]>("marks.covered")).map((c) => `${c.key} sur « ${c.text} »`);

/** Où l'étiquette se tient par rapport à son champ ; null : elle n'est pas dessinée. */
async function side(kit: Kit, key: string): Promise<"beside" | "under" | "over" | null> {
  const [b, a] = [await box(kit, key), await anchor(kit, key)];
  if (!b?.label) return null;
  const tag = b.label.rect;
  expect(overlap(tag, a), `${key} : l'étiquette ne recouvre pas le champ`).toBe(false);
  return tag.x >= a.x + a.width ? "beside" : tag.y >= a.y + a.height ? "under" : "over";
}

async function markAll(kit: Kit): Promise<void> {
  for (const key of FIELDS) expect(await kit.call("marks.mark", key, `#${key}`, "check")).toBe(true);
}

/** Ni deux étiquettes l'une sur l'autre, ni une étiquette sur un autre champ marqué. */
async function expectApart(kit: Kit): Promise<void> {
  const drawn = await Promise.all(FIELDS.map(async (key) => ({ key, tag: (await box(kit, key))?.label?.rect ?? null, field: await anchor(kit, key) })));
  for (const a of drawn) {
    for (const b of drawn) {
      if (a.key === b.key || !a.tag) continue;
      expect(overlap(a.tag, b.field), `étiquette de ${a.key} sur le champ ${b.key}`).toBe(false);
      if (b.tag) expect(overlap(a.tag, b.tag), `étiquettes de ${a.key} et ${b.key}`).toBe(false);
    }
  }
}

const help = (page: Page, id: string, text: string | null) => page.evaluate(([id, text]) => (window as any).__help(id, text), [id, text] as const);

test.beforeEach(async ({ kit }) => {
  await kit.open("marks-labels.html");
});

test("fenêtre large : l'étiquette se tient à droite du champ, jamais sur le libellé ni sur le champ voisin", async ({ kit }) => {
  await markAll(kit);
  expect(await covered(kit)).toEqual([]);
  await expectApart(kit);
  // Le libellé long court jusqu'au bord droit du champ : l'étiquette est à côté, pas dessus.
  expect(await side(kit, "pronouns")).toBe("beside");
  expect(await side(kit, "right")).toBe("beside");
  // Deux champs côte à côte : celui de gauche n'a pas de place à droite, il prend le dessous.
  expect(await side(kit, "first")).toBe("under");
  expect(await side(kit, "last")).toBe("beside");
});

test("fenêtre étroite : sous le champ ; au-dessus quand un texte d'aide est dessous et que le libellé laisse la place", async ({ kit, page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await markAll(kit);
  expect(await covered(kit)).toEqual([]);
  await expectApart(kit);
  expect(await side(kit, "pronouns")).toBe("under");
  expect(await side(kit, "right")).toBe("over");
  expect(await side(kit, "school")).toBe("under");
  // Toutes restent dans la page.
  for (const key of FIELDS) {
    const tag = (await box(kit, key))!.label!.rect;
    expect(tag.x, key).toBeGreaterThanOrEqual(0);
    expect(tag.x + tag.width, key).toBeLessThanOrEqual(390);
  }
});

test("la fenêtre change de largeur : l'étiquette change de place avec la mise en page", async ({ kit, page }) => {
  await markAll(kit);
  expect(await side(kit, "pronouns")).toBe("beside");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => side(kit, "pronouns")).toBe("under");
  expect(await covered(kit)).toEqual([]);
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect.poll(() => side(kit, "pronouns")).toBe("beside");
  expect(await covered(kit)).toEqual([]);
});

test("un texte arrive là où se tenait l'étiquette : elle s'écarte ; plus aucune place libre : elle se tait, le liseré reste", async ({ kit, page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await kit.call("marks.mark", "school", "#school", "check");
  await kit.call("marks.mark", "pronouns", "#pronouns", "check");
  expect(await side(kit, "school")).toBe("under");
  expect(await side(kit, "pronouns")).toBe("under");

  // Un message s'affiche sous le champ (aide, erreur de validation) : libellé court au-dessus, l'étiquette y passe.
  await help(page, "school-field", "Type the full name of your school, as written on your transcript.");
  await expect.poll(() => side(kit, "school")).toBe("over");
  expect(await covered(kit)).toEqual([]);

  // Libellé long au-dessus, message dessous, pas de marge à droite : nulle part où se poser sans masquer un texte.
  await help(page, "pronouns-field", "This answer is optional and is only used by the recruiting team to address you correctly.");
  await expect.poll(() => side(kit, "pronouns")).toBeNull();
  expect(await covered(kit)).toEqual([]);
  // La marque est toujours là — le liseré, sur le champ — et `has` le dit : un champ incertain reste écrit AVEC sa marque.
  expect(await kit.call("marks.has", "pronouns")).toBe(true);
  const [b, a] = [(await box(kit, "pronouns"))!, await anchor(kit, "pronouns")];
  expect(b.rect).toEqual(a);

  // Le message repart : l'étiquette revient.
  await help(page, "pronouns-field", null);
  await expect.poll(() => side(kit, "pronouns")).toBe("under");
});

test("un champ sûr n'a pas d'étiquette, et n'en prend la place à personne", async ({ kit }) => {
  await kit.call("marks.mark", "first", "#first", "sure");
  await kit.call("marks.mark", "last", "#last", "check");
  expect((await box(kit, "first"))!.label).toBeNull();
  expect(await side(kit, "last")).toBe("beside");
  // Relu, le champ de gauche reçoit sa coche : elle ne se pose pas sur le champ voisin.
  await kit.call("marks.mark", "first", "#first", "reviewed");
  const tick = await kit.evaluate<Rect | null>(`__kairo.marks.box("first").tick && __kairo.marks.box("first").tick.rect`);
  expect(tick).not.toBeNull();
  expect(overlap(tick!, await anchor(kit, "last"))).toBe(false);
});

test("défiler la fenêtre ne fait rien relire de la page : les étiquettes ne bougent pas", async ({ kit, page }) => {
  await markAll(kit);
  const before = await Promise.all(FIELDS.map((key) => side(kit, key)));
  const walks = () => kit.call<number>("marks.walks");
  await page.waitForTimeout(120);
  const base = await walks();
  await page.mouse.move(640, 400);
  await page.mouse.wheel(0, 120);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(120);
  await page.locator("#school").hover();
  await page.waitForTimeout(120);
  expect(await walks(), "relevés du texte de la page pendant le défilement et le survol").toBe(base);
  expect(await Promise.all(FIELDS.map((key) => side(kit, key)))).toEqual(before);
  // Une vraie cause (le formulaire change) en coûte un, pas un par cause.
  await page.evaluate(() => { for (let i = 0; i < 10; i += 1) document.body.setAttribute("data-step", String(i)); });
  await page.waitForTimeout(120);
  expect((await walks()) - base).toBe(1);
});
