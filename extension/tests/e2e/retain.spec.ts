/**
 * « Il demande, il retient » (décision du 13/10), de bout en bout avec la vraie extension : une
 * question que le profil ne sait pas est « à toi », avec sa raison et les options de la page ;
 * la personne y répond dans le panneau, la page reçoit sa réponse, et le panneau lui propose de
 * la retenir pour ses prochaines candidatures. « Ben » est joué par Playwright.
 */
import type { Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { OFFLINE_ARGS } from "../../bench/replay";
import { OUT, ROOT } from "../support/build";
import { unnamedControls, weakText } from "./a11y";
import { expect, FAKE_PORT, test, type Ext } from "./extension";
import { startFakeKairo, type FakeKairo } from "./fake-kairo";

const FORM = "https://boards.greenhouse.io/embed/job_app?for=acme&token=4012345";
const STATE = "Which U.S. state do you live in?";
const WHY = "Ton profil ne répond pas à cette question : réponds ici.";

test.use({ extArgs: OFFLINE_ARGS.map((a) => `${a} , EXCLUDE 127.0.0.1`) });

/** Le dossier que le cerveau rend : le prénom (profil), et une question qu'il ne devine pas. */
const DOSSIER = {
  version: 2,
  job: { provider: "greenhouse", board: "acme", gh_id: "4012345", title: "Software Engineering Intern", company: "Acme", location: "Zurich, CH", url: FORM, employment_type: null, duration: null, apply_urls: [FORM] },
  eligibility: { verdict: null, reasons: [], forced: false },
  fields: [
    { key: "first_name", label: "First Name", field_name: "first_name", type: "input_text", required: true, kind: "known", value: "Ada", source: "profile:identity.first_name", confidence: "high", flag: null, survey_key: "first_name", step: 0, rank: 0, widget: "text", class: "plain" },
    {
      key: "question_state", label: STATE, field_name: "question_state", type: "multi_value_single_select", required: true, kind: "unknown", value: "", source: "(aucune source)", confidence: "low", flag: "a_remplir",
      options: ["Alaska", "Arkansas", "California", "Kansas", "N/A - I do not reside in the above states"], advice: { why: WHY }, survey_key: "question_state", step: 0, rank: 1, widget: "react_select", class: "plain",
    },
  ],
  empty: ["question_state"], profile_missing: [], generated_at: "2026-10-13T10:00:00+00:00", hash: "0".repeat(24),
};

const react = (page: Page) => page.evaluate(() => (window as any).__state);

let kairo: FakeKairo;
test.beforeEach(async () => {
  kairo = await startFakeKairo({ port: FAKE_PORT, openUrl: FORM, jobRef: "acme/4012345", job: { title: "Software Engineering Intern", company: "Acme", location: "Zurich, CH" }, brain: () => structuredClone(DOSSIER) });
});
test.afterEach(async () => {
  await kairo.close();
});

async function openForm(ext: Ext): Promise<Page> {
  await ext.context.route("https://boards.greenhouse.io/**", (route) => {
    const url = new URL(route.request().url());
    const file = url.pathname === "/embed/job_app" ? path.join(ROOT, "tests/fixtures/react-form.html") : path.join(OUT, url.pathname.slice(1));
    return fs.existsSync(file) ? route.fulfill({ status: 200, contentType: file.endsWith(".js") ? "text/javascript" : "text/html; charset=utf-8", body: fs.readFileSync(file) }) : route.fulfill({ status: 404, body: "" });
  });
  const page = await ext.context.newPage();
  await page.goto(FORM);
  await expect.poll(() => kairo.state(), { timeout: 20_000 }).toBe("review");
  return page;
}

test("une question que le profil ne sait pas est posée — puis sa réponse se retient d'un clic", async ({ ext }) => {
  const page = await openForm(ext);
  // Rien n'a été deviné : la page n'a pas de réponse à cette question.
  expect((await react(page)).question_state).toBeUndefined();

  const panel = await ext.panel(page);
  await expect(panel.locator(".summary")).toHaveText("1 à toi · 0 à vérifier · 1 sûr");
  const row = panel.locator('li[data-key="question_state"]');
  await expect(row.locator(".note")).toHaveText(WHY.replace(" :", " :"));
  // Elle répond dans le panneau, avec les options de la page.
  const list = panel.getByLabel(`Réponse à « ${STATE} »`, { exact: true });
  await expect(list.locator("option")).toHaveText(["choisir…", "Alaska", "Arkansas", "California", "Kansas", "N/A - I do not reside in the above states"]);
  await list.selectOption("Kansas");
  await expect.poll(async () => (await react(page)).question_state?.label, { timeout: 15_000 }).toBe("Kansas");

  // Sa réponse reste sous ses yeux, avec le geste pour la garder.
  const mine = panel.getByRole("region", { name: "TES RÉPONSES" }).or(panel.locator("section[aria-labelledby=g-answered]"));
  await expect(mine.locator('li[data-key="question_state"]')).toBeVisible();
  await expect(panel.locator(".summary")).toHaveText("0 à toi · 0 à vérifier · 2 sûrs");
  const keep = panel.getByRole("button", { name: /^Retenir pour mes prochaines candidatures/ });
  await expect(keep).toHaveText("Retenir pour mes prochaines candidatures");
  expect(kairo.retained()).toEqual([]);
  expect(await weakText(panel)).toEqual([]);
  expect(await unnamedControls(panel)).toBe(0);
  expect(await panel.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await panel.screenshot({ path: path.join(ROOT, "test-results", "panneau-retenir.png"), fullPage: true });

  await keep.click();
  await expect.poll(() => kairo.retained()).toEqual([
    { scope: "", question: "which u s state do you live in", label: STATE, value: "Kansas", options: ["Alaska", "Arkansas", "California", "Kansas", "N/A - I do not reside in the above states"], profile_key: null },
  ]);
  // Retenue : la ligne le dit, là où elle vient de cliquer, et se défait d'un clic.
  const kept = mine.locator('li[data-key="question_state"] .retain');
  await expect(kept).toContainText("Retenue pour tes prochaines candidatures.");
  expect(await weakText(panel)).toEqual([]);
  await panel.screenshot({ path: path.join(ROOT, "test-results", "panneau-retenue.png"), fullPage: true });
  await kept.getByRole("button", { name: /^Oublier/ }).click();
  await expect.poll(() => kairo.retained()).toEqual([]);
  // La page, elle, n'a pas bougé : c'est toujours sa réponse.
  expect((await react(page)).question_state.label).toBe("Kansas");
});
