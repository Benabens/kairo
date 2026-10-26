/**
 * Publications et recherche (brief du 26/10), de bout en bout avec la vraie extension : sa liste
 * « Recherche et publications » est vide, la question « Publications » lui reste — rien n'est écrit
 * à sa place. Le panneau dit pourquoi, propose « Répondre « N/A » » d'un clic et le lien vers
 * Réglages ; le clic écrit « N/A » dans la page, et seulement là. « Ben » est joué par Playwright.
 */
import type { Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { OFFLINE_ARGS } from "../../bench/replay";
import { OUT, ROOT } from "../support/build";
import { expect, FAKE_PORT, test, type Ext } from "./extension";
import { startFakeKairo, type FakeKairo } from "./fake-kairo";

const FORM = "https://boards.greenhouse.io/embed/job_app?for=acme&token=4012346";
const WHY = "Ta liste « Recherche et publications » est vide : réponds ici, ou complète-la dans Réglages.";

test.use({ extArgs: OFFLINE_ARGS.map((a) => `${a} , EXCLUDE 127.0.0.1`) });

/** Le dossier que le cerveau rend (scraper/apply/research.py) : le prénom, et « Publications » laissée à elle. */
const DOSSIER = {
  version: 2,
  job: { provider: "greenhouse", board: "acme", gh_id: "4012346", title: "Quant Research Intern", company: "Acme", location: "Zurich, CH", url: FORM, employment_type: null, duration: null, apply_urls: [FORM] },
  eligibility: { verdict: null, reasons: [], forced: false },
  fields: [
    { key: "first_name", label: "First Name", field_name: "first_name", type: "input_text", required: true, kind: "known", value: "Ada", source: "profile:identity.first_name", confidence: "high", flag: null, survey_key: "first_name", step: 0, rank: 0, widget: "text", class: "plain" },
    {
      key: "question_1", label: "Publications", field_name: "question_1", type: "textarea", required: true, kind: "unknown", value: "", source: "profile:research", confidence: "low", flag: "a_remplir",
      advice: { why: WHY, choices: [{ label: "Répondre « N/A »", value: "N/A" }], add: "publication" }, survey_key: "question_1", step: 0, rank: 1, widget: "textarea", class: "plain",
    },
  ],
  empty: ["question_1"], profile_missing: [], generated_at: "2026-10-26T10:00:00+00:00", hash: "0".repeat(24),
};

const react = (page: Page) => page.evaluate(() => (window as any).__state);

let kairo: FakeKairo;
test.beforeEach(async () => {
  kairo = await startFakeKairo({ port: FAKE_PORT, openUrl: FORM, jobRef: "acme/4012346", job: { title: "Quant Research Intern", company: "Acme", location: "Zurich, CH" }, brain: () => structuredClone(DOSSIER) });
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

test("liste vide : la question lui reste, « N/A » s'écrit d'un clic, et Réglages est à un lien", async ({ ext }) => {
  const page = await openForm(ext);
  // Rien n'a été écrit à sa place.
  expect((await react(page)).question_1 ?? "").toBe("");

  const panel = await ext.panel(page);
  const row = panel.locator('li[data-key="question_1"]');
  await expect(row.locator(".note")).toHaveText(WHY);
  const add = row.getByRole("link", { name: "Ajouter une publication" });
  await expect(add).toHaveAttribute("href", /\/reglages#recherche$/);
  await expect(add).toHaveAttribute("target", "_blank");

  await row.getByRole("button", { name: "Répondre « N/A »" }).click();
  await expect.poll(async () => (await react(page)).question_1, { timeout: 15_000 }).toBe("N/A");
  // C'est désormais sa réponse : plus « à toi », plus de solution proposée.
  await expect(panel.locator(".summary")).toHaveText("0 à toi · 0 à vérifier · 2 sûrs");
  await expect(row.getByRole("button", { name: "Répondre « N/A »" })).toHaveCount(0);
});
