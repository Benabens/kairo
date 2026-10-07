/**
 * Marques sur un formulaire React CONTRÔLÉ avec la vraie bibliothèque react-select (fixture
 * tests/fixtures/react-form.tsx, bâtie comme Greenhouse) : la marque se pose là où le pilote
 * du contrôle le dit (`anchorOf`), et React peut redessiner autant qu'il veut.
 */
import type { Page } from "@playwright/test";
import { expect, test, type Kit } from "../support/kit";

interface Rect { x: number; y: number; width: number; height: number }
interface Box { rect: Rect; label: { text: string } | null; tip: { text: string } | null }

const box = (kit: Kit, key: string) => kit.call<Box | null>("marks.box", key);
const formHtml = (page: Page) => page.evaluate(() => document.getElementById("application-form")!.outerHTML);

/** La boîte recouvre l'ancre du pilote, à 2 px près (spec § 14.3). */
async function expectOnDriverAnchor(kit: Kit, key: string, selector: string): Promise<void> {
  await expect(async () => {
    const [b, a] = [await box(kit, key), (await kit.call<Rect | null>("anchorRect", selector))!];
    expect(b, `la marque de « ${key} » est dessinée`).not.toBeNull();
    for (const [got, want] of [[b!.rect.x, a.x], [b!.rect.y, a.y], [b!.rect.x + b!.rect.width, a.x + a.width], [b!.rect.y + b!.rect.height, a.y + a.height]] as const) {
      expect(Math.abs(got - want), `boîte ${JSON.stringify(b!.rect)} / ancre ${JSON.stringify(a)}`).toBeLessThanOrEqual(2);
    }
  }).toPass({ timeout: 1500 });
}

const FIELDS = [
  ["first_name", "#first_name", "sure"], ["why", "#question_1", "check"], ["phone", "#phone", "sure"], ["state", "#question_state", "check"],
  ["teams", "#question_teams", "reviewed"], ["resume", ".file-upload", "failed"], ["consent", "#gdpr_demographic_data_consent_given", "check"],
] as const;

test.beforeEach(async ({ kit }) => {
  await kit.open("react-form.html");
});

test.afterEach(async ({ kit, page }) => {
  // Règle n° 1 : le calque n'envoie rien au bouton final ni au formulaire.
  expect(await page.evaluate(() => (window as any).__final)).toEqual([]);
  expect(await kit.call("marks.banned")).toEqual({ requestAnimationFrame: 0, setInterval: 0 });
});

test("chaque champ écrit porte sa marque sur l'ancre de son pilote, et React n'en garde aucune trace", async ({ kit, page }) => {
  await kit.call("write", "#first_name", "Ada");
  await kit.call("write", "#question_1", "Because I build things.");
  await kit.call("write", "#phone", "+33 7 69 95 30 33");
  await kit.call("write", "#question_state", "Kansas");
  await kit.call("write", "#question_teams", ["Web"]);
  await kit.call("write", "#gdpr_demographic_data_consent_given", true);
  const written = await formHtml(page);

  for (const [key, selector, state] of FIELDS) expect(await kit.call("marks.markControl", key, selector, state), key).toBe(true);
  for (const [key, selector] of FIELDS) {
    await expectOnDriverAnchor(kit, key, selector);
    expect(await kit.call("marks.has", key), key).toBe(true);
  }
  expect((await box(kit, "state"))!.label!.text).toBe("À VÉRIFIER");
  // Aucun attribut, aucune classe, aucun style ajouté aux éléments du formulaire.
  expect(await formHtml(page)).toBe(written);

  // React redessine : la liste gagne des pastilles et passe sur plusieurs lignes, le CV remplace son bouton par un nom de fichier.
  const low = (await kit.call<Rect>("anchorRect", "#question_teams")).height;
  await kit.call("write", "#question_teams", ["Web", "Mobile", "Security", "Backend", "Full Stack"]);
  await page.setViewportSize({ width: 420, height: 900 });
  expect((await kit.call<Rect>("anchorRect", "#question_teams")).height).toBeGreaterThan(low + 10);
  await kit.call("write", ".file-upload", "ada-cv.pdf", { fileSpec: { name: "ada-cv.pdf", type: "application/pdf", text: "%PDF-1.4 test" } });
  for (const [key, selector] of FIELDS) await expectOnDriverAnchor(kit, key, selector);

  // À la confirmation de l'envoi les marques partent ; le formulaire est celui que React a rendu, rien de plus.
  const rendered = await formHtml(page);
  await kit.call("marks.clear");
  expect(await kit.call("marks.count")).toBe(0);
  expect(await formHtml(page)).toBe(rendered);
});

test("la bulle s'efface tant que la liste du champ est ouverte : elle ne masque pas les options", async ({ kit, page }) => {
  await kit.call("write", "#question_state", "Kansas");
  await kit.call("marks.markControl", "state", "#question_state", "check");
  const tip = async () => (await box(kit, "state"))!.tip;

  // Ben ouvre la liste pour corriger : le menu se déploie sous le champ, là où serait la bulle.
  await page.locator(".select__control:has(#question_state)").click();
  await expect(page.locator(".select__menu")).toBeVisible();
  expect(await tip()).toBeNull();
  // Liste refermée, le champ garde le focus : la bulle revient.
  await page.keyboard.press("Escape");
  await expect(page.locator(".select__menu")).toHaveCount(0);
  await expect.poll(tip).not.toBeNull();
  expect(await kit.call("marks.chosen")).toEqual(["state"]);
});
