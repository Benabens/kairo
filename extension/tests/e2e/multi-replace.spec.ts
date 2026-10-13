/**
 * Question à choix MULTIPLE de Greenhouse (genre, origine) : la réponse de la personne
 * REMPLACE celle que le copilote avait écrite. Constat du premier vrai envoi (13/10) : la
 * candidature portait « I don't wish to answer » ET « Man ».
 *
 * De bout en bout sur un vrai formulaire du banc (Monzo : ses questions démographiques sont des
 * listes multiples), rejoué hors ligne avec son vrai JavaScript : la vraie extension, le panneau,
 * et un faux Kairo qui tient le dossier avec les VRAIES fonctions de l'app. « Ben » est joué par
 * Playwright. Jamais la touche Entrée, jamais un clic sur un bouton du formulaire.
 */
import type { Page } from "@playwright/test";
import { OFFLINE_ARGS, answerLiveCalls, finalButton, replay, spyFinalButton } from "../../bench/replay";
import { expect, FAKE_PORT, test, type Ext } from "./extension";
import { startFakeKairo, type FakeKairo } from "./fake-kairo";

test.use({ extArgs: OFFLINE_ARGS.map((a) => `${a} , EXCLUDE 127.0.0.1`) });
test.setTimeout(90_000);

const WITNESS = "monzo-software-engineer-intern";
const GENDER = "demographic_627";
const LABEL = "How would you describe your gender identity?";
const OPTIONS = ["Prefer not to say", "Genderqueer / Genderfluid", "Man", "Non-binary", "Woman", "I identify in another way (please share)"];

/** Le dossier que le cerveau rendrait : le prénom, et la question de genre avec la réponse du profil. */
const DOSSIER = {
  version: 2,
  job: { provider: "greenhouse", board: "monzo", gh_id: "8156261", title: "Associate Software Engineer - Intern", company: "Monzo", location: null, url: null, employment_type: null, duration: null, apply_urls: [] },
  eligibility: { verdict: null, reasons: [], forced: false },
  fields: [
    { key: "first_name", label: "First Name", field_name: "first_name", type: "input_text", required: true, kind: "known", value: "Ada", source: "profile:identity.first_name", confidence: "high", flag: null, survey_key: "first_name", step: 0, rank: 0, widget: "text", class: "plain" },
    {
      key: GENDER, label: LABEL, field_name: GENDER, type: "multi_value_multi_select", required: false, kind: "sensitive", value: "Prefer not to say", options: OPTIONS,
      source: "profile:(local)", confidence: "high", flag: "sensitive", answered: true, profile_key: "eeo.gender", survey_key: "627", step: 0, rank: 1, widget: "react_select", class: "eeo",
    },
  ],
  empty: [], profile_missing: [], generated_at: "2026-10-13T10:00:00+00:00", hash: "0".repeat(24),
};

/** Les pastilles que la page montre pour la question de genre. */
const chips = (page: Page) =>
  page.locator('[id="627"]').locator("xpath=ancestor::*[contains(concat(' ', normalize-space(@class), ' '), ' select__control ')][1]").locator(".select__multi-value__label").allInnerTexts();
/** La réponse que le dossier porte pour la question de genre, telle que le panneau la reçoit. */
const answer = (kairo: FakeKairo) => kairo.view().fields.find((f) => f.key === GENDER)!.value;

let kairo: FakeKairo;
test.beforeEach(async () => {
  kairo = await startFakeKairo({ port: FAKE_PORT, openUrl: "https://job-boards.greenhouse.io/embed/job_app?for=monzo&token=8156261", jobRef: "monzo/8156261", job: { title: "Associate Software Engineer - Intern", company: "Monzo", location: null }, brain: () => structuredClone(DOSSIER) });
});
test.afterEach(async () => {
  await kairo.close();
});

/** Le vrai formulaire, rempli par le copilote : la question de genre montre la réponse du dossier. */
async function filled(ext: Ext): Promise<Page> {
  await spyFinalButton(ext.context);
  const live = await replay(ext.context, WITNESS);
  await answerLiveCalls(ext.context);
  await ext.context.route(`http://127.0.0.1:${FAKE_PORT}/**`, (route) => route.continue());
  const page = await ext.context.newPage();
  await page.goto(live.url);
  await expect.poll(() => kairo.state(), { timeout: 60_000, intervals: [500] }).toBe("review");
  await expect.poll(() => chips(page)).toEqual(["Prefer not to say"]);
  return page;
}

test("elle choisit une autre réponse dans le panneau : la page ne montre plus que celle-là", async ({ ext }) => {
  const page = await filled(ext);
  const panel = await ext.panel(page);
  await panel.getByRole("button", { name: "ordre de la page" }).click();
  await panel.locator(`li[data-key="${GENDER}"] .toggle`).click();
  const boxes = panel.getByRole("group", { name: `Réponse à « ${LABEL} »` });
  await expect(boxes.getByLabel("Prefer not to say", { exact: true })).toBeChecked();
  // (La case suit le dossier : elle se coche quand Kairo a pris la réponse.)
  await boxes.getByLabel("Man", { exact: true }).click();
  await expect(boxes.getByLabel("Man", { exact: true })).toBeChecked();
  await expect(boxes.getByLabel("Prefer not to say", { exact: true })).not.toBeChecked();

  await expect.poll(() => chips(page), { timeout: 15_000 }).toEqual(["Man"]);
  expect(answer(kairo)).toEqual(["Man"]);
  expect((await finalButton(page)).events).toEqual([]);
});

test("elle choisit une autre réponse à la main dans la page : celle du copilote s'en va", async ({ ext }) => {
  const page = await filled(ext);
  await page.bringToFront();
  // Son geste : un vrai clic sur la liste, puis sur l'option — la liste, multiple, l'AJOUTE.
  await page.locator('[id="627"]').locator("xpath=ancestor::*[contains(concat(' ', normalize-space(@class), ' '), ' select__control ')][1]").click();
  await page.locator('[id="react-select-627-listbox"] [role=option]', { hasText: /^Man$/ }).click();
  await page.keyboard.press("Escape");

  await expect.poll(() => chips(page), { timeout: 15_000 }).toEqual(["Man"]);
  await expect.poll(() => answer(kairo)).toEqual(["Man"]);
  expect((await finalButton(page)).events).toEqual([]);
});

test("deux vraies réponses choisies à la main restent toutes les deux (choix multiple)", async ({ ext }) => {
  const page = await filled(ext);
  await page.bringToFront();
  const control = page.locator('[id="627"]').locator("xpath=ancestor::*[contains(concat(' ', normalize-space(@class), ' '), ' select__control ')][1]");
  const pick = async (option: string): Promise<void> => {
    await control.click();
    await page.locator('[id="react-select-627-listbox"] [role=option]', { hasText: new RegExp(`^${option}$`) }).click();
    await page.keyboard.press("Escape");
  };
  await pick("Man");
  // Le « ne pas répondre » du copilote s'en va ; elle continue ensuite, à son rythme.
  await expect.poll(() => chips(page), { timeout: 15_000 }).toEqual(["Man"]);
  await pick("Non-binary");

  await expect.poll(() => chips(page), { timeout: 15_000 }).toEqual(["Man", "Non-binary"]);
  await expect.poll(() => answer(kairo)).toEqual(["Man", "Non-binary"]);
});

test("elle retire sa réponse dans le panneau : la page ne la montre plus", async ({ ext }) => {
  const page = await filled(ext);
  const panel = await ext.panel(page);
  await panel.getByRole("button", { name: "ordre de la page" }).click();
  await panel.locator(`li[data-key="${GENDER}"] .toggle`).click();
  const box = panel.getByRole("group", { name: `Réponse à « ${LABEL} »` }).getByLabel("Prefer not to say", { exact: true });
  await box.click();
  await expect(box).not.toBeChecked();

  await expect.poll(() => chips(page), { timeout: 15_000 }).toEqual([]);
  expect(answer(kairo)).toEqual([]);
  expect((await finalButton(page)).events).toEqual([]);
});
