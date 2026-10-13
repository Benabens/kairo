/**
 * Un site qui demande un compte candidat avant le formulaire (test réel du 13/10 : Eightfold
 * chez Millennium — mur de connexion, puis « Créez votre profil », puis le formulaire). La vraie
 * extension, le VRAI cerveau (profil fictif « Ada Martin »), un portail FICTIF à page unique :
 * le vrai gabarit d'Eightfold est derrière un compte, il n'est pas enregistrable.
 *
 * Ce que ces essais tiennent (règles de la spec § 1 et § 8.3) :
 *  - le copilote ne se connecte jamais et ne crée jamais de compte : il n'écrit dans aucun champ
 *    de la page de connexion et ne touche aucun de ses boutons ; le remplissage attend, « bloqué :
 *    connexion requise », et le dit ;
 *  - dès que la personne est connectée, il reprend seul ;
 *  - « crée ton profil » : il préremplit le nom ; le bouton est à elle, et son clic n'est pas
 *    pris pour l'envoi de la candidature.
 */
import type { Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { OFFLINE_ARGS } from "../../bench/replay";
import { ROOT } from "../support/build";
import { expect, FAKE_PORT, test, type Ext } from "./extension";
import { startFakeKairo, type FakeKairo } from "./fake-kairo";

test.use({ extArgs: OFFLINE_ARGS.map((a) => `${a} , EXCLUDE 127.0.0.1`) });
test.setTimeout(120_000);

const FORM = "https://careers.example.org/apply/42";
const ADA = path.join(ROOT, "tests/e2e/ada");

let kairo: FakeKairo;
test.beforeEach(async () => {
  kairo = await startFakeKairo({
    port: FAKE_PORT,
    openUrl: FORM,
    jobRef: null,
    job: { title: "Software Engineering Intern", company: "Example Corp", location: "Zurich, CH" },
    brain: (survey) =>
      JSON.parse(
        execFileSync("uv", ["run", "python", "copilot_bench.py"], {
          cwd: path.join(ROOT, "../scraper"),
          input: JSON.stringify({ survey, schema: null, token: "careers.example.org", job_id: "offre-42", url: FORM, profile: path.join(ADA, "profile.yaml"), provider: "generic", form_urls: [FORM] }),
          encoding: "utf8",
        }),
      ),
  });
});
test.afterEach(async () => {
  await kairo.close();
});

/** L'onglet de la candidature, ouvert par l'extension pour CE remplissage, sur le portail fictif. */
async function openFromKairo(ext: Ext): Promise<Page> {
  await ext.sw.evaluate(async (data) => {
    await chrome.storage.local.set({ "file:cv": { name: "ada-martin-cv.pdf", type: "application/pdf", data } });
  }, fs.readFileSync(path.join(ADA, "ada-martin-cv.pdf")).toString("base64"));
  const html = fs.readFileSync(path.join(ROOT, "tests/fixtures/login-wall.html"));
  await ext.context.route("https://careers.example.org/**", (route) => route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: html }));
  const fiche = `http://127.0.0.1:${FAKE_PORT}/fiche`;
  await ext.context.route(fiche, (route) => route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: "<!doctype html><title>Kairo</title>" }));
  const site = await ext.context.newPage();
  await site.goto(fiche);
  const opening = ext.context.waitForEvent("page");
  await site.evaluate(([id]) => new Promise((done) => chrome.runtime.sendMessage(id as string, { type: "kairo:batch", batchId: "33333333-3333-4333-8333-333333333333" }, done)), [ext.id] as const);
  const page = await opening;
  // Playwright ne sert pas toujours la première navigation d'un onglet ouvert par l'extension : la page est rechargée à son adresse.
  await page.goto(FORM);
  return page;
}

type Touch = { id: string; type: string; trusted: boolean };
const touched = (page: Page): Promise<Touch[]> => page.evaluate(() => (window as unknown as { __touched: Touch[] }).__touched);
const value = (page: Page, id: string): Promise<string | null> => page.evaluate((i) => (document.getElementById(i) as HTMLInputElement | null)?.value ?? null, id);
const patches = (): Record<string, unknown>[] => kairo.calls.filter((c) => c.method === "PATCH").map((c) => c.body as Record<string, unknown>);
const surveys = (): number => kairo.calls.filter((c) => c.path.endsWith("/survey")).length;

test("mur de connexion : rien n'y est écrit ni cliqué, le remplissage attend et le dit ; connectée, il reprend seul — le nom du profil prérempli, le bouton à elle", async ({ ext }) => {
  const page = await openFromKairo(ext);
  const panel = await ext.panel(page);
  await panel.getByRole("group", { name: "Remplir cette page ?" }).getByRole("button", { name: "Remplir cette page" }).click();

  // 1. Le mur de connexion : « bloqué : connexion requise », dit dans le panneau.
  await expect.poll(() => kairo.state(), { timeout: 15_000 }).toBe("blocked");
  expect(patches().at(-1)).toMatchObject({ state: "blocked", blockedReason: "login_required" });
  await expect(panel.getByText("Ce site demande une connexion avant le formulaire.")).toBeVisible();
  await expect(panel.getByText("je ne le fais jamais à ta place")).toBeVisible();
  // Aucun relevé n'est parti, aucun champ n'est écrit, aucun bouton n'est touché.
  await page.waitForTimeout(1500);
  expect(surveys()).toBe(0);
  expect([await value(page, "lem"), await value(page, "lpw")]).toEqual(["", ""]);
  expect(await touched(page)).toEqual([]);

  // 2. La PERSONNE se connecte (ici : l'essai, par de vrais gestes).
  await page.locator("#lem").fill("ada.martin@example.org");
  await page.locator("#lpw").fill("un-mot-de-passe-a-elle");
  await page.locator("#signin").click();
  const byCopilot = (list: Touch[]): Touch[] => list.filter((t) => !t.trusted);
  expect(byCopilot(await touched(page)), "aucun événement fabriqué sur la page de connexion").toEqual([]);
  // Ni son e-mail ni son mot de passe ne sont partis chez Kairo.
  expect(JSON.stringify(kairo.calls)).not.toMatch(/un-mot-de-passe-a-elle/);

  // 3. « Create your profile » : le copilote reprend seul et préremplit le nom ; le bouton reste à elle.
  await expect.poll(() => value(page, "pfn"), { timeout: 45_000 }).toBe("Ada");
  await expect.poll(() => value(page, "pln"), { timeout: 15_000 }).toBe("Martin");
  await expect.poll(() => kairo.state(), { timeout: 15_000 }).toBe("review");
  // (Le pointeur de la personne est resté là où elle a cliqué « Sign in » : ses propres survols ne comptent pas.)
  expect(byCopilot(await touched(page)), "aucun événement fabriqué sur « Save »").toEqual([]);
  const before = patches().length;

  // 4. Elle clique « Save » : ce n'est pas l'envoi de la candidature.
  await page.locator("#save").click();
  await expect.poll(() => value(page, "fn"), { timeout: 45_000 }).toBe("Ada");
  await expect.poll(async () => page.evaluate(() => (document.getElementById("cv") as HTMLInputElement).files?.[0]?.name ?? ""), { timeout: 15_000 }).toBe("ada-martin-cv.pdf");
  expect(patches().slice(before).map((p) => p.state), "son clic sur « Save » n'est jamais lu comme un envoi").not.toContain("unconfirmed");
  await expect.poll(() => kairo.state(), { timeout: 15_000 }).toBe("review");

  // 5. Ni « Save » ni le bouton final du formulaire n'ont reçu d'événement fabriqué.
  expect(byCopilot(await touched(page))).toEqual([]);
});

test("une annonce avec un simple lien « Sign in » dans son en-tête n'est pas un mur de connexion", async ({ ext }) => {
  const page = await openFromKairo(ext);
  // La page d'annonce : ni champ de connexion, ni formulaire — seulement le lien de l'en-tête.
  await page.evaluate(() => document.getElementById("app")!.replaceChildren(Object.assign(document.createElement("p"), { textContent: "We are hiring interns. Apply now!" })));
  const panel = await ext.panel(page);
  await panel.getByRole("group", { name: "Remplir cette page ?" }).getByRole("button", { name: "Remplir cette page" }).click();
  await page.waitForTimeout(2500);
  expect(patches().map((p) => p.state)).not.toContain("blocked");
});
