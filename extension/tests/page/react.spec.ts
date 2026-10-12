/**
 * Pilotes face à un formulaire React CONTRÔLÉ et à la vraie bibliothèque react-select
 * (fixture tests/fixtures/react-form.tsx, bâtie comme le formulaire de Greenhouse). Chaque
 * test relit ce que REACT sait (`window.__state`), pas seulement le DOM : c'est ce qui partirait.
 * Leçons de la nuit du 05/10 (spec § 5.1) rejouées ici en événements synthétiques.
 */
import type { Page } from "@playwright/test";
import { expect, test } from "../support/kit";

const state = (page: Page) => page.evaluate(() => (window as any).__state);
const finalEvents = (page: Page) => page.evaluate(() => (window as any).__final);

test.beforeEach(async ({ kit }) => {
  await kit.open("react-form.html");
});

test.afterEach(async ({ page }) => {
  // Règle n° 1 : aucun pilote n'envoie rien au bouton final ni au formulaire.
  expect(await finalEvents(page)).toEqual([]);
});

test("un champ React contrôlé retient la valeur écrite", async ({ kit, page }) => {
  expect(await kit.call("write", "#first_name", "Ada")).toEqual({ status: "ok", shown: "Ada", changed: true });
  expect(await kit.call("write", "#question_1", "Because I build things.")).toMatchObject({ status: "ok" });
  expect(await state(page)).toMatchObject({ first_name: "Ada", question_1: "Because I build things." });
});

test("react-select : l'option exacte est cliquée — « Kansas », pas « Arkansas »", async ({ kit, page }) => {
  expect(await kit.call("widget", "#question_state")).toBe("react_select");
  expect(await kit.call("read", "#question_state")).toBe("");
  expect(await kit.call("write", "#question_state", "Kansas")).toEqual({ status: "ok", shown: "Kansas", changed: true });
  expect((await state(page)).question_state).toEqual({ value: "Kansas", label: "Kansas" });
  await expect(page.locator(".select__menu")).toHaveCount(0);
});

test("react-select : sans option correspondante rien n'est choisi, la liste est rendue et refermée", async ({ kit, page }) => {
  expect(await kit.call("write", "#question_auth", "Maybe")).toEqual({ status: "failed", reason: "no_option", options: ["Yes", "No"] });
  expect((await state(page)).question_auth).toBeUndefined();
  await expect(page.locator(".select__menu")).toHaveCount(0);
});

test("react-select : une valeur déjà choisie est remplacée, et relue", async ({ kit, page }) => {
  await kit.call("write", "#question_auth", "Yes");
  expect(await kit.call("write", "#question_auth", "No")).toEqual({ status: "ok", shown: "No", changed: true });
  expect((await state(page)).question_auth.label).toBe("No");
});

test("react-select multiple : chaque option devient une pastille", async ({ kit, page }) => {
  expect(await kit.call("write", "#question_teams", ["Web", "Backend"])).toMatchObject({ status: "ok", changed: true });
  expect(((await state(page)).question_teams as { label: string }[]).map((o) => o.label).sort()).toEqual(["Backend", "Web"]);
  expect(await kit.call("read", "#question_teams")).toEqual(expect.arrayContaining(["Web", "Backend"]));
});

test("liste distante (ville) : la suggestion dont le premier segment est la ville, dans le pays du profil", async ({ kit, page }) => {
  // « Lausanne » ramène aussi « Le Mont-sur-Lausanne » et « Lausanne 25 » : une seule commence par la ville.
  expect(await kit.call("write", "#candidate-location", "Lausanne", { countryNames: ["Switzerland", "Suisse"] })).toEqual({
    status: "ok", shown: "Lausanne, Vaud, Switzerland", changed: true,
  });
  expect((await state(page))["candidate-location"].label).toBe("Lausanne, Vaud, Switzerland");
});

test("liste distante : deux villes homonymes que le pays ne départage pas → aucune", async ({ kit, page }) => {
  expect(await kit.call("write", "#candidate-location", "Springfield", { countryNames: ["Switzerland"] })).toMatchObject({
    status: "failed", reason: "ambiguous",
  });
  expect((await state(page))["candidate-location"]).toBeUndefined();
  // Le pays du profil départage Paris (France) de Paris (Texas).
  expect(await kit.call("write", "#candidate-location", "Paris", { countryNames: ["France"] })).toMatchObject({
    status: "ok", shown: "Paris, Île-de-France, France",
  });
});

test("téléphone à indicatif séparé : le pays de l'indicatif, puis le numéro national", async ({ kit, page }) => {
  expect(await kit.call("widget", "#phone")).toBe("phone_intl");
  expect(await kit.call("write", "#phone", "+33 7 69 95 30 33")).toMatchObject({ status: "ok", changed: true });
  const s = await state(page);
  expect(s.country.label).toBe("France +33");
  expect(s.phone).toBe("7 69 95 30 33");
  expect(String(await kit.call("read", "#phone")).replace(/\D/g, "")).toBe("33769953033");
});

test("téléphone : un indicatif partagé par plusieurs pays n'est jamais deviné", async ({ kit, page }) => {
  expect(await kit.call("write", "#phone", "+44 20 7946 0000")).toMatchObject({ status: "failed", reason: "ambiguous" });
  expect(await kit.call("write", "#phone", "+1 415 555 0100")).toMatchObject({ status: "failed", reason: "ambiguous" });
  const s = await state(page);
  expect(s.country).toBeUndefined();
  expect(s.phone ?? "").toBe("");
});

test("dépôt du CV par le champ fichier, relu dans le nom affiché", async ({ kit, page }) => {
  expect(await kit.call("widget", ".file-upload")).toBe("file");
  expect(await kit.call("write", ".file-upload", "ada-martin-cv.pdf")).toEqual({ status: "failed", reason: "no_file" });
  const res = await kit.call("write", ".file-upload", "ada-martin-cv.pdf", { fileSpec: { name: "ada-martin-cv.pdf", type: "application/pdf", text: "%PDF-1.4 test" } });
  expect(res).toEqual({ status: "ok", shown: "ada-martin-cv.pdf", changed: true });
  expect((await state(page)).resume).toEqual({ name: "ada-martin-cv.pdf", size: 13 });
});

test("les pilotes ne prennent jamais le focus de la page : Ben peut taper ailleurs pendant le remplissage", async ({ kit, page }) => {
  // Aucun pilote n'appelle `focus()` : ils envoient des événements `focus` synthétiques. C'est
  // ce qui les rend indépendants du focus du document (onglet caché, panneau latéral actif).
  // Le cas « onglet réellement caché » ne se rejoue pas ici — Playwright émule le focus de
  // toutes ses pages : il est éprouvé à part, en CDP brut (bench/hidden-tab).
  await page.locator("#question_1").focus();
  expect(await kit.call("write", "#question_state", "Kansas")).toMatchObject({ status: "ok", shown: "Kansas" });
  expect(await kit.call("write", "#first_name", "Ada")).toMatchObject({ status: "ok" });
  expect(await kit.call("write", "#phone", "+33 7 69 95 30 33")).toMatchObject({ status: "ok" });
  expect(await page.evaluate(() => document.activeElement?.id)).toBe("question_1");
  expect(await state(page)).toMatchObject({ first_name: "Ada", phone: "7 69 95 30 33" });
});
